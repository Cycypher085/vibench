import { afterEach, expect, test } from 'bun:test';
import { fakeServer } from './support/fake-server.ts';
import { run, sessionEnv } from './support/run.ts';
import * as data from './support/fixtures.ts';

import { renderComments } from '../src/render.ts';

test('comments show Coordinator snapshots alongside older authors', () => {
  const rendered = renderComments([
    { at: 'a', text: '1', author: { type: 'coordinator', title: null, worker: null } },
    { at: 'b', text: '2', author: { type: 'coordinator', title: '设计', worker: 'guide' } },
    { at: 'c', text: '3', author: { type: 'client', name: 'old' } },
    { at: 'd', text: '4', author: { type: 'user' } },
  ]);
  for (const line of ['a Coordinator 的 Router:', 'b Coordinator『设计』的 Worker guide:', 'c 客户端「old」:', 'd you:'])
    expect(rendered).toContain(line);
});

const servers: ReturnType<typeof fakeServer>[] = [];
afterEach(() => { for (const server of servers.splice(0)) server.stop(); });
function setup(options: Parameters<typeof fakeServer>[0] = {}) {
  const server = fakeServer(options); servers.push(server); return server;
}
const agentPaths = (server: ReturnType<typeof setup>) =>
  server.requests.filter(r => r.path.startsWith('/agent/v1/')).map(r => r.path + r.search);
const review = { kind: 'review', verdict: null, confirmItems: [] } as const;
const cases = [
  { args: ['submission', 'verification'], value: data.submission, path: '/submissions/verification', text: 'merge session' },
  { args: ['submission', 'review'], value: { ...data.submission, ...review }, path: '/submissions/review', text: 'Report' },
  { args: ['artifacts'], value: [data.artifact], path: '/artifacts', text: 'a b.txt' },
  { args: ['artifact', 'a b.txt'], value: data.artifact, path: '/artifacts/a%20b.txt', text: '/copies/v2/a b.txt' },
  { args: ['comments'], value: data.comments, path: '/comments', text: 'agent in #12, session #3 "执行"' },
  { args: ['activity'], value: data.activity, path: '/activity', text: 'stage="to_merge"' },
];
for (const c of cases) {
  test(`${c.args.join(' ')} text and JSON, with numbered issue`, async () => {
    const server = setup();
    const text = await run(c.args, sessionEnv(server.url));
    expect(text).toMatchObject({ code: 0, stderr: '' }); expect(text.stdout).toContain(c.text);
    const json = await run([...c.args, '--issue', '2', '--json'], sessionEnv(server.url));
    expect(json.code).toBe(0); expect(JSON.parse(json.stdout)).toEqual(c.value);
    expect(server.requests.some(r => r.path === `/agent/v1/issues/2${c.path}`)).toBe(true);
  });
  test(`${c.args.join(' ')} missing interface and empty data`, async () => {
    const server = setup({ readRoutes: false });
    const missing = await run(c.args, sessionEnv(server.url));
    expect(missing.code).toBe(1); expect(missing.stderr).toContain('Server 版本较旧');
    server.set({ readRoutes: true, emptyReads: true });
    const empty = await run(c.args, sessionEnv(server.url));
    expect(empty.code).toBe(0); expect(empty.stdout).toContain('No ');
  });
}
test('submission preserves full report, conclusion, confirmations and unavailable file', async () => {
  const server = setup(); const r = await run(['submission', 'verification'], sessionEnv(server.url));
  for (const text of [data.submission.report!.content!, ' check phone ', 'look at phone', 'unavailable: only on another device', '2026-11-09T01:00:00Z', 'Session #2']) expect(r.stdout).toContain(text);
});
test('submission says which one of how many, and lists every one by number', async () => {
  const server = setup();
  const latest = await run(['submission', 'verification'], sessionEnv(server.url));
  expect(latest.stdout).toStartWith('verification #2 of 2 (latest)\n');
  expect(latest.stdout).toEndWith('\nSubmissions:\n' +
    '#1 · 2026-11-09T00:00:00Z · Session #2 · needs_user · invalidated 2026-11-09T01:00:00Z · " check phone "\n' +
    '#2 · 2026-11-09T00:00:00Z · Session #2 · needs_user · " check phone "\n');
  expect(latest.stdout).not.toMatch(/version|record|batch|round/i);
  const first = await run(['submission', 'review', '--number', '1'], sessionEnv(server.url));
  expect(first).toMatchObject({ code: 0, stderr: '' });
  expect(first.stdout).toStartWith('review #1 of 2\n');
  expect(first.stdout).not.toContain('Verdict:');
  expect(agentPaths(server).at(-1)).toBe('/agent/v1/submissions/review?number=1');
});
test('numbers and versions are routed; one that does not exist keeps the server message', async () => {
  const server = setup();
  for (const [args, flag, message] of [
    [['submission', 'verification'], '--number', 'verification 没有第 9 次，一共 2 次'],
    [['submission', 'review'], '--number', 'review 没有第 9 次，一共 2 次'],
    [['artifact', 'a b.txt'], '--version', '产物 a b.txt 没有第 9 版'],
  ] as const) {
    expect((await run([...args, flag, '1'], sessionEnv(server.url))).code).toBe(0);
    expect(agentPaths(server).at(-1)).toEndWith(`?${flag.slice(2)}=1`);
    const before = agentPaths(server).length;
    const r = await run([...args, flag, '9'], sessionEnv(server.url));
    expect(r.code).toBe(1); expect(r.stderr).toContain(message); expect(r.stderr).not.toContain('Server 版本较旧');
    expect(agentPaths(server).length).toBe(before + 1);
  }
  expect((await run(['activity', '--last', '200'], sessionEnv(server.url))).code).toBe(0);
  expect(server.requests.at(-1)?.search).toBe('?last=200');
});
test('record and its --version are a hidden alias of submission and --number', async () => {
  const server = setup();
  for (const [alias, command] of [
    [['record', 'verification', '--version', '1'], ['submission', 'verification', '--number', '1']],
    [['record', 'review'], ['submission', 'review']],
    [['record', 'verification', '--issue', '2', '--json'], ['submission', 'verification', '--issue', '2', '--json']],
  ]) {
    const expected = await run(command!, sessionEnv(server.url));
    const asked = agentPaths(server).at(-1);
    const got = await run(alias!, sessionEnv(server.url));
    expect(got).toEqual(expected); expect(got.code).toBe(0);
    expect(agentPaths(server).at(-1)).toBe(asked!);
  }
  expect(agentPaths(server).some(path => path.includes('/records/'))).toBe(false);
});
test('help lists submission with --number and never record', async () => {
  const r = await run(['--help'], {});
  expect(r.stdout).toContain('vibench submission verification [--number <N>]');
  expect(r.stdout).toContain('vibench submission review [--number <N>]');
  expect(r.stdout).toContain('[--title <title>]');
  expect(r.stdout).not.toMatch(/record|batch/i);
});
test('against a server from before submissions, submission falls back to records and renames the fields', async () => {
  const fresh = setup(); const old = setup({ submissionRoutes: false });
  for (const args of [
    ['submission', 'verification'],
    ['submission', 'review', '--number', '1'],
    ['record', 'verification', '--version', '2'],
    ['submission', 'verification', '--issue', '2'],
  ]) {
    const expected = await run(args, sessionEnv(fresh.url));
    const got = await run(args, sessionEnv(old.url));
    expect(got).toEqual(expected); expect(got.code).toBe(0);
  }
  // JSON keeps the meaning, not the key order. A server from before submissions had no verification
  // plan to send: the fallback says null, as a newer server does for none.
  const legacy = JSON.parse((await run(['submission', 'verification', '--json'], sessionEnv(old.url))).stdout);
  expect(legacy).toEqual({ ...data.submission, verificationPlan: null });
  expect(Object.hasOwn(legacy, 'verificationPlan')).toBe(true);
  expect(JSON.parse((await run(['submission', 'review', '--json'], sessionEnv(old.url))).stdout)).toEqual({ ...data.submission, ...review, verificationPlan: null });
  expect(agentPaths(old)).toEqual(expect.arrayContaining([
    '/agent/v1/submissions/review?number=1', '/agent/v1/records/review?version=1',
    '/agent/v1/issues/2/submissions/verification', '/agent/v1/issues/2/records/acceptance',
  ]));
  const index = agentPaths(old).indexOf('/agent/v1/submissions/review?number=1');
  expect(agentPaths(old)[index + 1]).toBe('/agent/v1/records/review?version=1');
});
test('the fallback is one step: an old server’s own refusal is kept, and nothing at all is a too old server', async () => {
  const old = setup({ submissionRoutes: false });
  const missing = await run(['submission', 'verification', '--number', '9'], sessionEnv(old.url));
  expect(missing.code).toBe(1); expect(missing.stderr).toContain('没有第 9 版'); expect(missing.stderr).not.toContain('Server 版本较旧');
  expect(agentPaths(old)).toEqual(['/agent/v1/submissions/verification?number=9', '/agent/v1/records/acceptance?version=9']);
  old.set({ emptyReads: true });
  const none = await run(['submission', 'review'], sessionEnv(old.url));
  expect(none).toMatchObject({ code: 0, stdout: 'No submissions.\n' });
  const ancient = setup({ readRoutes: false });
  const r = await run(['submission', 'review'], sessionEnv(ancient.url));
  expect(r.code).toBe(1); expect(r.stderr).toContain('Server 版本较旧');
  expect(agentPaths(ancient)).toEqual(['/agent/v1/submissions/review', '/agent/v1/records/review']);
  const other = setup({ readRoutes: false });
  await run(['artifacts'], sessionEnv(other.url));
  expect(agentPaths(other)).toEqual(['/agent/v1/artifacts']);
});
test('artifacts read batchTitle from a server before submissions as submissionTitle', async () => {
  const fresh = setup(); const old = setup({ submissionRoutes: false });
  for (const args of [['artifacts'], ['artifact', 'a b.txt'], ['artifact', 'a b.txt', '--version', '1']]) {
    const expected = await run(args, sessionEnv(fresh.url));
    expect(await run(args, sessionEnv(old.url))).toEqual(expected);
  }
  expect(JSON.parse((await run(['artifacts', '--json'], sessionEnv(old.url))).stdout)).toEqual([data.artifact]);
  const text = await run(['artifact', 'a b.txt'], sessionEnv(old.url));
  expect(text.stdout).toContain('Submission: results\n');
  expect(text.stdout).toContain('v1 · 2026-11-09T00:00:00Z · results · Session #2\n');
  expect(text.stdout).not.toMatch(/batch/i);
  expect(JSON.parse((await run(['artifact', 'a b.txt', '--json'], sessionEnv(old.url))).stdout)).toEqual(data.artifact);
});
test('invalid command arguments fail before requests', async () => {
  const server = setup();
  for (const args of [
    ['artifact'], ['submission'], ['submission', 'other'], ['record'], ['record', 'other'],
    ['submission', 'verification', '--version', '1'], ['submission', 'verification', '--number', '0'], ['plan', '--number', '1'],
    ['artifact', 'a', '--number', '1'], ['activity', '--version', '1'], ['artifact', 'a', '--last', '1'],
    ['activity', '--last', '0'], ['activity', '--last', '201'],
  ]) expect((await run(args, sessionEnv(server.url))).code).toBe(2);
  expect(server.requests).toHaveLength(0);
});
test('0.10 keeps issue, plan, session and Reporter report working against an old server', async () => {
  const server = setup({ readRoutes: false, reportFacts: false });
  for (const args of [['issue'], ['plan'], ['session', '1'], ['report', '--development', 'done', '--verification', 'none', '--conclusion', ' original conclusion ']]) {
    const r = await run(args, sessionEnv(server.url)); expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).not.toContain('Development:'); expect(r.stdout).not.toContain('Verification:'); expect(r.stdout).not.toContain('Verdict:');
  }
  expect(server.reports).toHaveLength(1);
  expect(JSON.parse(server.reports[0]!.fields.manifest!)).toMatchObject({ conclusion: ' original conclusion ' });
  server.set({ reportFacts: true });
  const r = await run(['session', '1'], sessionEnv(server.url));
  expect(r.stdout).toContain('Development: not applicable'); expect(r.stdout).toContain('Verification: done'); expect(r.stdout).toContain('Verdict: pass'); expect(r.stdout).toContain(' original conclusion ');
});
