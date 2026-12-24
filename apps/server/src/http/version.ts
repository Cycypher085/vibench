import { tunnelContextOf } from '../relay/ingress.ts';
import { getConnInfo } from '@hono/node-server/conninfo';
import { getCookie } from 'hono/cookie';
import type { MiddlewareHandler } from 'hono';
import type { VersionInfo } from '@vibench/http';
import { API_VERSION, API_VERSION_HEADER, TUNNEL_VERSION, TUNNEL_VERSION_HEADER } from '@vibench/connection/version';
import { PROTOCOL_VERSION } from '@vibench/protocol';
import type { Config } from '../config.ts';

export function serverVersions(config: Config): VersionInfo {
  return { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION, dispatcherProtocolVersion: PROTOCOL_VERSION, build: config.buildId };
}

/**
 * The files a browser opens itself (an <img src>, a frame, a new tab), which cannot carry the version
 * headers: they may carry the versions in the query instead. An issue's stored file, a Coordinator's
 * stored file and the file a Coordinator's reply names (API 92); not their `state`, read with fetch.
 */
const OPENED_FILES = [
  /^\/api\/issues\/[^/]+\/files\/[^/]+$/,
  /^\/api\/coordinators\/[^/]+\/files\/[^/]+$/,
  /^\/api\/coordinators\/[^/]+\/artifacts\/[^/]+\/tree\/.+$/,
  /^\/api\/coordinators\/[^/]+\/reply-files\/[^/]+$/,
];

/** Runs before authentication, cookie renewal, body decoding and every business operation. */
export function versionGate(versions: VersionInfo): MiddlewareHandler {
  return async (c, next) => {
    c.header(API_VERSION_HEADER, String(versions.apiVersion));
    c.header(TUNNEL_VERSION_HEADER, String(versions.tunnelVersion));
    if (c.req.method === 'GET' && c.req.path === '/api/version') {
      c.header('Cache-Control', 'no-store');
      return c.json(versions);
    }
    const url = new URL(c.req.url);
    const queryAllowed = c.req.method === 'GET' && ['/api/stream', '/api/herdr/terminal/stream'].includes(c.req.path)
      || ['GET', 'HEAD'].includes(c.req.method) && OPENED_FILES.some(route => route.test(c.req.path));
    const fields = [[API_VERSION_HEADER, 'apiVersion'], [TUNNEL_VERSION_HEADER, 'tunnelVersion']] as const;
    let invalid = false;
    const values = fields.map(([header, query]) => {
      const head = c.req.header(header);
      const queries = url.searchParams.getAll(query);
      if (queries.length > 1 || queries.some(value => !validInteger(value)) || head !== undefined && !validInteger(head)) invalid = true;
      if (head !== undefined && queries.length && Number(head) !== Number(queries[0])) invalid = true;
      return head ?? (queryAllowed ? queries[0] : undefined);
    });
    const missing = values.some(value => value === undefined);
    if (!invalid && values.every(value => value === undefined) && !url.searchParams.has('apiVersion') && !url.searchParams.has('tunnelVersion')
      && c.req.method === 'GET' && c.req.path === '/api/auth/me' && getCookie(c, 'vibench_session') === undefined
      && !tunnelContextOf(c.req.raw)) {
      const address = getConnInfo(c).remote.address;
      if (address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1') return next();
    }
    const mismatch = Number(values[0]) !== versions.apiVersion || Number(values[1]) !== versions.tunnelVersion;
    if (invalid || missing || mismatch) {
      const status = invalid ? 400 : missing ? 428 : 409;
      const code = invalid ? 'invalid_version' : missing ? 'version_required' : 'version_mismatch';
      const message = invalid ? '版本格式不正确' : missing ? '请求必须携带接口和隧道版本' : '页面与主机版本不一致';
      c.header('Cache-Control', 'no-store');
      return c.json({ error: { code, message }, versions }, status);
    }
    await next();
    // Reapply to raw Responses (files/ranges), including error-handler responses.
    c.header(API_VERSION_HEADER, String(versions.apiVersion));
    c.header(TUNNEL_VERSION_HEADER, String(versions.tunnelVersion));
  };
}
function validInteger(value: string): boolean {
  return /^[0-9]+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0;
}
