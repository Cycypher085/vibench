import type { Context } from 'hono';
import { AppError } from '../errors.ts';
import { tunnelContextOf } from '../relay/ingress.ts';

export function requireDirectCli(c: Context): void {
  if (tunnelContextOf(c.req.raw))
    throw new AppError(403, 'tunnel_not_allowed', '命令行客户端需要直接连接主机');
}

export function isCliAuthorizationRoute(method: string, path: string): boolean {
  return method === 'POST' && (path === '/api/cli/authorizations' || path === '/api/cli/authorizations/token');
}

export function clientNotAllowed(message = '命令行客户端没有这项权限'): AppError {
  return new AppError(403, 'client_not_allowed', message);
}

export function sessionNotAllowed(): AppError {
  return new AppError(403, 'session_not_allowed', '只有做事的会话能读取上次的选择、上传附件、在本项目建草稿');
}

export const WORKER_EXPORT_PATH = '/api/coordinators/current/work-report/export';

export function isReportExport(method: string, path: string) {
  return method === 'GET' && /^\/api\/coordinators\/[^/]+\/work-report\/export$/.test(path);
}

/** All three permissions share the same read operations. Logout can only revoke the caller. */
const clientRoutes = new Set([
  'GET /api/projects',
  'GET /api/coordinators',
  'GET /api/workbench',
  'GET /api/issue-choices',
  'GET /api/cli/whoami',
  'POST /api/cli/logout',
]);

function isCreateRoute(method: string, path: string): boolean {
  return method === 'POST' && (path === '/api/attachments' || /^\/api\/projects\/[^/]+\/issues$/.test(path));
}

export function isSessionRoute(method: string, path: string): boolean {
  return (method === 'GET' && path === '/api/issue-choices') || isCreateRoute(method, path);
}

/** Minimum permission; the create handler checks start after reading the body. */
export function cliRoutePermission(method: string, path: string): 'read' | 'write' | undefined {
  if (clientRoutes.has(method + ' ' + path)) return 'read';
  if (isReportExport(method, path)) return 'read';
  if (isCreateRoute(method, path)) return 'write';
}
