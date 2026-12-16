import { json } from './api/http';
import { health } from './api/health';
import { base64 } from './api/base64';
import { obfuscate } from './api/obfuscate';
import type { ApiHandler } from './api/http';

/**
 * Worker entry point.
 *
 * - `/api/*` is routed to the handlers below (wrangler.toml sets
 *   `run_worker_first = ["/api/*"]`, so only these requests invoke this code).
 * - Everything else is served straight from the static assets in `dist/`
 *   via the `ASSETS` binding.
 */
interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS: AssetFetcher;
}

const ROUTES: Record<string, ApiHandler> = {
  '/api/health': health,
  '/api/base64': base64,
  '/api/obfuscate': obfuscate,
};

/** Collapse duplicate slashes and drop the trailing slash. */
function normalizePath(pathname: string): string {
  const collapsed = pathname.replace(/\/{2,}/g, '/');
  return collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = normalizePath(url.pathname);

    const handler = ROUTES[pathname];
    if (handler) return handler(request);

    // Unknown API path: answer in JSON instead of falling through to assets.
    if (pathname.startsWith('/api/') || pathname === '/api') {
      return json({ ok: false, error: 'not_found', message: `No API route for ${pathname}` }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};