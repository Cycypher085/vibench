import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { resolveVibenchHome } from '@vibench/home';
import type { AgentIssueListItem, CliClient, Project, WorkbenchList } from '@vibench/http';
import { api, CliError, SESSION_VARIABLES, type ClientAccess } from './client.ts';
import { renderIdentity, renderOverview, renderProjects } from './render.ts';
import { DEVICE_HOME_VARIABLE } from './update.ts';
import type { ClientArgs } from './client-args.ts';

export const SESSION_ENV_HINT = `若在 Vibench 会话里，请检查 shell_environment_policy 是否传入 ${[...SESSION_VARIABLES, DEVICE_HOME_VARIABLE].join('、')}。`;

export async function serverAddress(option: string | undefined, saved: string[]): Promise<string> {
  const address = option ?? (process.env.VIBENCH_SERVER || undefined) ?? (saved.length === 1 ? saved[0] : undefined);
  if (address) {
    const url = URL.parse(address);
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new CliError('Server 地址须为 http(s) 地址，可用 --server 指定', 2);
    return url.href.replace(/\/+$/, '');
  }
  const configPath = join(resolveVibenchHome(process.env, homedir()), 'config.toml');
  const { readConfig, settings } = await import('./admin/config.ts');
  const config = existsSync(configPath) ? readConfig(configPath).config : { values: {}, unknown: {} };
  return `http://127.0.0.1:${settings(config).server.port}`;
}

export function selectProject(projects: Project[], selector: string | undefined, cwd: string): Project {
  let matches: Project[];
  if (selector !== undefined) {
    const key = selector.toLowerCase();
    const id = projects.find(p => p.id.toLowerCase() === key);
    if (id) return id;
    matches = projects.filter(p => p.name.toLowerCase() === key);
  } else {
    const directory = resolve(cwd);
    const roots = projects.map(project => ({ project, path: resolve(project.path) }))
      .filter(({ path }) => directory === path || directory.startsWith(path.endsWith(sep) ? path : path + sep));
    const longest = Math.max(...roots.map(root => root.path.length));
    matches = roots.filter(root => root.path.length === longest).map(root => root.project);
  }
  if (matches.length === 1) return matches[0]!;
  const reason = matches.length ? '匹配到多个项目' : `没有匹配到项目（${selector ?? cwd}）`;
  throw new CliError(reason + '，请用 --project <id> 指定：\n' + renderProjects(matches.length ? matches : projects) + SESSION_ENV_HINT);
}

export const clientAccess = (url: string, auth?: string): ClientAccess => ({ url, auth });

export async function getProjects(access: ClientAccess): Promise<Project[]> {
  return (await api<{ projects: Project[] }>(access, { method: 'GET', path: '/api/projects' })).projects;
}

export function getClientIdentity(access: ClientAccess): Promise<CliClient> {
  return api<CliClient>(access, { method: 'GET', path: '/api/cli/whoami' });
}

export async function readClientSummary(access: ClientAccess, kind: 'overview' | 'whoami' | 'projects', json: boolean) {
  let data: unknown;
  let output: string;
  if (kind === 'overview') {
    const overview = await api<WorkbenchList>(access, { method: 'GET', path: '/api/workbench' });
    data = overview;
    output = json ? '' : renderOverview(overview);
  } else if (kind === 'projects') {
    const projects = await getProjects(access);
    data = projects;
    output = renderProjects(projects);
  } else {
    const client = await getClientIdentity(access);
    data = { server: access.url, ...client };
    output = renderIdentity(access.url, client);
  }
  process.stdout.write(json ? JSON.stringify(data, null, 2) + '\n' : output);
}

export function filterIssues(issues: AgentIssueListItem[], options: ClientArgs): AgentIssueListItem[] {
  return issues.filter(i => options.statuses ? options.statuses.includes(i.status) : options.all || (i.status !== 'done' && i.status !== 'cancelled'));
}
