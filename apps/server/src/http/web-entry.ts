import { getRequestListener } from '@hono/node-server';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import sirv from 'sirv';

const YEAR_SECONDS = 31_536_000;

// Main, device and tunnel listeners all share the app. No request header grants this capability.
const webRequests = new WeakSet<Request>();

export function fromWebEntry(request: Request): boolean {
  return webRequests.has(request);
}

export interface WebEntryOptions {
  /** The Web's compiled output (apps/web/dist). */
  dist: string;
  fetch: Parameters<typeof getRequestListener>[0];
  /** One line per finished request. */
  log: (line: string) => void;
}

/** Paths of the app that are not for a browser; without this the page fallback would answer them with the index. */
const INTERNAL = /^\/(dispatcher|agent|cli|healthz|mcp)(\/|$)/;

/**
 * The browser entrance of this Mac (live): the Web's files and /api/*, nothing else. The routes of the
 * dispatcher and the command line are not here, so they are 404 on this port without a deny list.
 */
export function createWebEntry(options: WebEntryOptions): RequestListener {
  const api = getRequestListener((request, bindings) => {
    webRequests.add(request);
    return options.fetch(request, bindings);
  });
  const notFound = (res: ServerResponse) => {
    res.statusCode = 404;
    res.setHeader('Content-Length', '0');
    res.end();
  };
  const assets = sirv(options.dist, { etag: true, maxAge: YEAR_SECONDS, immutable: true });
  const pages = sirv(options.dist, {
    etag: true,
    single: true,
    setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
  });

  return (req, res) => {
    const startedAt = Date.now();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    // A response that sets its own (an artifact file: SAMEORIGIN) wins, writeHead() merges over this.
    res.setHeader('X-Frame-Options', 'DENY');
    const path = routePath(req);
    if (path !== '/api/usage/pages')
      res.once('close', () =>
        options.log(`${req.method} ${pathOf(req)} ${res.statusCode} ${Date.now() - startedAt}ms`),
      );
    if (path.startsWith('/api/')) return api(req, res);
    if (INTERNAL.test(path) || (req.method !== 'GET' && req.method !== 'HEAD')) return notFound(res);
    if (path.startsWith('/assets/')) return assets(req, res, () => notFound(res));
    return pages(req, res, () => notFound(res));
  };
}

/** The path only: a query string can carry a token, and the log should not. */
function pathOf(req: IncomingMessage): string {
  return (req.url ?? '/').split('?')[0]!;
}

/**
 * The path as the app will see it: the request URL is normalised the WHATWG way (dot segments, `%2e`) before the
 * router gets it, so `/api/../dispatcher/pair` must be judged as `/dispatcher/pair` (as in device-entry.ts).
 */
function routePath(req: IncomingMessage): string {
  try {
    return new URL(req.url ?? '/', 'http://web-entry.invalid').pathname;
  } catch {
    return '';
  }
}
