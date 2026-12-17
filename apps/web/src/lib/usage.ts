import { usagePages } from '@vibench/connection/usage';
import type { UsagePageRequest } from '@vibench/http';
import { matchRoutes } from 'react-router';

const templates = usagePages.map((path) => ({ path }));

export function pageReport(pathname: string, agentCheck: boolean): UsagePageRequest | undefined {
  const page = matchRoutes(templates, pathname)?.[0]?.route.path;
  if (page) return agentCheck ? { page, agentCheck } : { page };
}
