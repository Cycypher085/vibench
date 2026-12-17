// Portless routes (P20, live-switch spec 准备阶段 4, S7). `portless alias` replaces another alias of the same
// name without a word (portless 0.15.8 RouteStore.addRoute), so before setup suggests a name and before the
// launcher registers one, they look at `portless list` themselves and never take over a name another port holds.
// 0.15.8 has no machine-readable listing: the routes come from its text, and text with no line this reads gives
// no table rather than a guess (no `.localhost` address is better than someone else's route taken over).

/** How a portless run went: code null when it did not run or did not finish in time. */
export interface RunResult {
  code: number | null;
  stdout: string;
  stderr?: string;
}

/** Runs portless with `args` and `env` added to its environment; null when there is no portless. */
export type RunPortless = (args: string[], env: Record<string, string>) => RunResult | null | Promise<RunResult | null>;

/** Host name (`vibench.localhost`) → the localhost port it points to. */
export type Routes = Map<string, number>;

export type ListedRoutes = { routes: Routes } | { problem: string; missing?: true };

const ROUTE = /^\s*https?:\/\/([^\s/:]+)(?::\d+)?\s+->\s+localhost:(\d+)\s+\((?:alias|pid \d+)\)\s*$/;

/**
 * `portless list` (0.15.8, NO_COLOR=1): one line per route, `https://<host>[:<proxy port>]  ->  localhost:<port>
 * (alias|pid N)`, other lines (the heading, tailscale/ngrok URLs) skipped; `No active routes.` is an empty table.
 * null when the text has no line this knows.
 */
export function parseRoutes(text: string): Routes | null {
  const routes: Routes = new Map();
  let known = false;
  for (const line of text.split('\n')) {
    if (line.trim() === 'No active routes.') known = true;
    const match = ROUTE.exec(line);
    if (!match) continue;
    known = true;
    routes.set(match[1]!.toLowerCase(), Number(match[2]));
  }
  return known ? routes : null;
}

function firstLine(text: string | undefined): string {
  return (text ?? '').trim().split('\n')[0] ?? '';
}

/** `portless list` with NO_COLOR=1 through `run`: the routes, or why there are none to go by. */
export async function portlessRoutes(run: RunPortless): Promise<ListedRoutes> {
  const result = await run(['list'], { NO_COLOR: '1' });
  if (!result) return { problem: '没有装 Portless', missing: true };
  if (result.code === null) return { problem: 'portless list 没有正常结束（超时或运行不了）' };
  if (result.code !== 0)
    return { problem: `portless list 退出码 ${result.code}：${firstLine(result.stderr) || firstLine(result.stdout)}` };
  const routes = parseRoutes(result.stdout);
  if (!routes) return { problem: `portless list 的输出认不出（Portless 换了格式？）：${firstLine(result.stdout)}` };
  return { routes };
}

export type NameState = { kind: 'free' } | { kind: 'ours' } | { kind: 'taken'; port: number };

/** Whether `<name>.localhost` is free, already points to `port` (this host's web port), or another port holds it. */
export function nameState(routes: Routes, name: string, port: number): NameState {
  const held = routes.get(`${name}.localhost`);
  if (held === undefined) return { kind: 'free' };
  return held === port ? { kind: 'ours' } : { kind: 'taken', port: held };
}

/** `portless list` through SystemFacts.run (setup, config set): NO_COLOR=1 by /usr/bin/env, within 3 seconds. */
export function runWithSystem(run: (command: string[], timeoutMs: number) => RunResult, bin: string): RunPortless {
  return (args, env) =>
    run(['/usr/bin/env', ...Object.entries(env).map(([key, value]) => `${key}=${value}`), bin, ...args], 3000);
}
