// Reading `portless list` (P20, live-switch spec 准备阶段 4): Portless 0.15.8 prints no machine-readable form,
// so the routes come from its text; text it cannot read gives no table at all rather than a guess.
import { describe, expect, test } from 'bun:test';
import { nameState, parseRoutes, portlessRoutes } from '../../src/admin/portless.ts';

// What 0.15.8's listRoutes prints with NO_COLOR=1 (dist/cli.js; checked against a real `portless list`).
const LISTED = [
  '',
  'Active routes:',
  '',
  '  https://grafana.localhost  ->  localhost:13000  (alias)',
  '  https://vibench.localhost  ->  localhost:4621  (alias)',
  '  https://storybook.vibench.localhost  ->  localhost:4610  (pid 4242)',
  '    tailscale: https://atlas.tail0000.ts.net',
  '  https://vibench-live.localhost:1355  ->  localhost:4638  (alias)',
  '  http://plain.localhost:8080  ->  localhost:3000  (pid 7)',
  '',
  '',
].join('\n');

describe('parseRoutes', () => {
  test('alias and pid lines, with and without the proxy port, https and http; other lines skipped', () => {
    expect(parseRoutes(LISTED)).toEqual(
      new Map([
        ['grafana.localhost', 13000],
        ['vibench.localhost', 4621],
        ['storybook.vibench.localhost', 4610],
        ['vibench-live.localhost', 4638],
        ['plain.localhost', 3000],
      ]),
    );
  });

  test('No active routes. is an empty table', () => {
    expect(parseRoutes('No active routes.\nStart an app with: portless <name> <command>\n')).toEqual(new Map());
  });

  test('text with no line it knows: not read, no guess', () => {
    expect(parseRoutes('')).toBeNull();
    expect(parseRoutes('Routes\n  vibench.localhost => 4621\n')).toBeNull();
    expect(
      parseRoutes('\u001b[34m\nActive routes:\n\u001b[0m  \u001b[36mhttps://vibench.localhost\u001b[0m\n'),
    ).toBeNull();
  });
});

describe('portlessRoutes', () => {
  test('asks for `list` with NO_COLOR=1; a failure or unreadable text is a reason', async () => {
    const calls: unknown[] = [];
    const listed = await portlessRoutes((args, env) => (calls.push([args, env]), { code: 0, stdout: LISTED }));
    expect(calls).toEqual([[['list'], { NO_COLOR: '1' }]]);
    expect('routes' in listed && listed.routes.get('vibench.localhost')).toBe(4621);
    expect(await portlessRoutes(async () => ({ code: 1, stdout: '', stderr: 'proxy not running\n' }))).toEqual({
      problem: 'portless list 退出码 1：proxy not running',
    });
    expect(await portlessRoutes(() => ({ code: null, stdout: '' }))).toEqual({
      problem: 'portless list 没有正常结束（超时或运行不了）',
    });
    expect(await portlessRoutes(() => ({ code: 0, stdout: 'Something new\n' }))).toEqual({
      problem: 'portless list 的输出认不出（Portless 换了格式？）：Something new',
    });
    expect(await portlessRoutes(() => null)).toEqual({ problem: '没有装 Portless', missing: true });
  });
});

test('nameState: free, already ours, or taken by another port', () => {
  const routes = parseRoutes(LISTED)!;
  expect(nameState(routes, 'my-mac', 4638)).toEqual({ kind: 'free' });
  expect(nameState(routes, 'vibench-live', 4638)).toEqual({ kind: 'ours' });
  expect(nameState(routes, 'vibench', 4638)).toEqual({ kind: 'taken', port: 4621 });
  // storybook.vibench is another name: it does not hold vibench.
  expect(nameState(new Map([['storybook.vibench.localhost', 4610]]), 'vibench', 4638)).toEqual({ kind: 'free' });
});
