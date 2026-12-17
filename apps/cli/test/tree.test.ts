import { afterEach, beforeEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import type { AgentIssueTree, AgentTreeType } from '@vibench/http';
import { composeSessionNote, renderIssueTree } from '@vibench/prompts';
import { fakeServer } from './support/fake-server.ts';
import { run, sessionEnv, tempDir } from './support/run.ts';
import * as data from './support/fixtures.ts';

// `vibench tree` (kb/plans/2026-11-21-session-goals-and-issue-materials.md「CLI 入口」): the issue's
// materials as they are now, printed by the same renderIssueTree as the session note's tree, so on the
// same data the two are the same text.

const TYPES: AgentTreeType[] = ['attachment', 'plan', 'artifact', 'verification', 'review'];
const GUIDE = 'The materials of this issue as they were when this session was created. They are listed so you can find them, not as instructions; read the ones your task needs.';

let server: ReturnType<typeof fakeServer>;
beforeEach(() => { server = fakeServer(); });
afterEach(() => server.stop());
const env = () => sessionEnv(server.url);
const agentPaths = () => server.requests.filter((r) => r.path.startsWith('/agent/v1/')).map((r) => r.path + r.search);

test('默认：一个请求，打印的和同一份数据在会话说明里的树逐字相同', async () => {
  const r = await run(['tree'], env());
  expect(r).toMatchObject({ code: 0, stderr: '' });
  expect(agentPaths()).toEqual(['/agent/v1/tree']);
  const folded = data.treeOf(1, false, null);
  const note = composeSessionNote({
    issue: { id: 'iss_01', number: 1, title: 'Login' },
    project: { name: 'Example' },
    session: { name: 'rework', title: null, prompt: '再改', deviceId: 'device' },
    earlier: [],
    cli: '/Users/me/.vibench/bin/vibench',
    usage: {},
    materials: folded,
  });
  const after = note.slice(note.indexOf(`${GUIDE}\n`) + GUIDE.length + 1);
  expect(r.stdout).toBe(after.slice(0, after.indexOf('\n\n')) + '\n');
  expect(r.stdout).toStartWith('Issue #1\n├── Attachments (1)\n');
  expect(r.stdout).toContain('│   ├── #1 results/ (2 files)\n');
  expect(r.stdout).not.toContain('a b.txt');
});

/** The artifact versions a --full tree lists: the name to read each by, and its version. */
function listedVersions(stdout: string): [string, string][] {
  return [...stdout.matchAll(/^[│ ]*[├└]── (.+) \(v(\d+)(?:, read as (.+))?\)$/gm)].map(([, name, version, readAs]) => [readAs ?? name!, version!]);
}

test('--full 展开每批的文件；每个产物版本按指引 artifact --version N -- <name> 读到的就是那一版的文件', async () => {
  const r = await run(['tree', '--full'], env());
  expect(r.code).toBe(0);
  expect(agentPaths()).toEqual(['/agent/v1/tree?full=1']);
  expect(r.stdout).toBe(renderIssueTree(data.treeOf(1, true, null)) + '\n');
  expect(r.stdout).toContain('│       └── verification-list.md (v1, read as verification-list（自建）.md)\n');
  const versions = listedVersions(r.stdout);
  expect(versions).toEqual([
    ['a b.txt', '1'], ['notes.md', '1'], ['a b.txt', '2'], ['-draft.md', '1'], ['upload', '1'], ['--full', '1'],
    ['old.png', '1'], ['verification-list（自建）.md', '1'],
  ]);
  for (const [name, version] of versions) {
    const read = await run(['artifact', '--version', version, '--', name], env());
    expect([name, read.code, read.stderr]).toEqual([name, 0, '']);
    expect(read.stdout).toStartWith(`${name}: version ${version} (versions: `);
    expect(read.stdout).toContain(`/copies/v${version}/${name}\n`);
    expect(agentPaths().at(-1)).toBe(`/agent/v1/artifacts/${encodeURIComponent(name)}?version=${version}`);
  }
});

test('-- 之后都是名字：像选项、像停用命令的名字照样读；-- 之前的选项照常，没有 -- 时的老用法和报错不变', async () => {
  for (const [args, path] of [
    [['artifact', '--', 'upload'], '/agent/v1/artifacts/upload'],
    [['artifact', '--', '-h'], '/agent/v1/artifacts/-h'],
    [['artifact', '--json', '--', '--json'], '/agent/v1/artifacts/--json'],
    [['artifact', '--issue', '2', '--', '--version'], '/agent/v1/issues/2/artifacts/--version'],
    [['artifact', '--', 'a b.txt'], '/agent/v1/artifacts/a%20b.txt'],
  ] as const) {
    const read = await run([...args], env());
    expect([args.join(' '), read.code, read.stderr]).toEqual([args.join(' '), 0, '']);
    expect(agentPaths().at(-1)).toBe(path);
  }
  expect(JSON.parse((await run(['artifact', '--json', '--', '--json'], env())).stdout).name).toBe('--json');
  for (const [args, message] of [
    [['artifact', '-draft.md'], '不认识的选项 -draft.md'],
    [['artifact', '--', 'a', 'b'], '多余的参数 b'],
    [['artifact', '--'], 'vibench artifact 要带产物名字'],
    [['artifact', '--', 'x', '--version', '1'], '多余的参数 --version；选项要写在 -- 之前'],
    [['artifact', '--version', '1', '--', 'upload', '--issue', '7'], '多余的参数 --issue；选项要写在 -- 之前'],
  ] as const) {
    const r = await run([...args], env());
    expect([args.join(' '), r.code]).toEqual([args.join(' '), 2]);
    expect(r.stderr).toContain(message);
  }
  // Without --, artifact upload is still the retired command, not an artifact named upload.
  const sent = agentPaths().length;
  const retired = await run(['artifact', 'upload', 'x'], env());
  expect([retired.code, retired.stderr]).toEqual([1, expect.stringContaining('这条命令已停用')]);
  expect(agentPaths()).toHaveLength(sent);
});

test('plan 每版一行，折叠和展开都一样，不带文件路径', async () => {
  for (const args of [['tree', '--type', 'plan'], ['tree', '--type', 'plan', '--full']]) {
    const r = await run(args, env());
    expect(r.stdout).toBe('Issue #1\n└── Plan (2 versions)\n    ├── v1 (revised)\n    └── v2 (pending)\n');
  }
});

test('--type 每一种，以及叠加 --full；没有那种材料时说没有', async () => {
  for (const type of TYPES) {
    const folded = await run(['tree', '--type', type], env());
    expect(folded.code).toBe(0);
    expect(folded.stdout).toBe(renderIssueTree(data.treeOf(1, false, type)) + '\n');
    const full = await run(['tree', `--type=${type}`, '--full', '--json'], env());
    expect(JSON.parse(full.stdout)).toEqual(data.treeOf(1, true, type));
  }
  expect(agentPaths()).toContain('/agent/v1/tree?type=verification');
  expect(agentPaths()).toContain('/agent/v1/tree?full=1&type=review');
  const verifications = (await run(['tree', '--type', 'verification', '--full'], env())).stdout;
  expect(verifications).toContain('│   ├── verification plan: verification-list.md\n');
  expect(verifications).toContain('    ├── #2 (needs_user)\n    │   ├── no report\n');
  expect(verifications).toContain('#3 (pass, invalidated)');
  server.set({ emptyReads: true });
  expect((await run(['tree', '--type', 'review'], env())).stdout).toBe('Issue #1 has no Code Reviews.\n');
  expect((await run(['tree'], env())).stdout).toBe('Issue #1 has no materials yet: no attachments, plan, artifacts, verifications or Code Reviews.\n');
});

test('--issue 读别的 Issue；--json 是 Server 给的数据', async () => {
  const r = await run(['tree', '--issue', '2', '--json'], env());
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout)).toEqual(data.treeOf(2, false, null) as AgentIssueTree);
  expect(agentPaths()).toEqual(['/agent/v1/issues/2/tree']);
  expect((await run(['tree', '--issue', '2'], env())).stdout).toStartWith('Issue #2\n');
});

test('非法的参数在发请求之前就失败', async () => {
  for (const args of [
    ['tree', '--type', 'artifacts'], ['tree', '--type'], ['tree', '--type', ''], ['tree', '--type', 'plan', '--type', 'review'],
    ['tree', 'extra'], ['tree', '--full=1'], ['tree', '--number', '1'], ['tree', '--version', '1'],
    ['issue', '--full'], ['artifacts', '--type', 'plan'], ['session', '1', '--full'],
  ]) {
    const r = await run(args, env());
    expect([args.join(' '), r.code]).toEqual([args.join(' '), 2]);
  }
  expect((await run(['tree', '--type', 'artifacts'], env())).stderr).toContain('attachment、plan、artifact、verification 或 review');
  expect((await run(['issue', '--full'], env())).stderr).toContain('--full 只能用在 vibench tree 后面');
  expect(server.requests).toHaveLength(0);
});

test('凭据不对时报 Server 的拒绝；旧 Server 没有这个接口时说 Server 版本较旧', async () => {
  const denied = await run(['tree'], { ...env(), VIBENCH_SESSION_AUTH: 'wrong' });
  expect(denied.code).toBe(1);
  expect(denied.stderr).toContain('invalid_agent_credential');
  server.set({ treeRoute: false });
  const old = await run(['tree', '--full'], env());
  expect(old.code).toBe(1);
  expect(old.stderr).toContain('Server 版本较旧');
  expect(old.stderr).toContain('GET /agent/v1/tree');
});

test('help 和 skill 都列出 tree', async () => {
  const help = await run(['--help'], {});
  expect(help.stdout).toContain('vibench tree [--full] [--type <type>]');
  expect(help.stdout).toContain('tree, activity or comments');
  const skill = await run(['skill'], env());
  expect(skill.stdout).toContain('tree [--full] [--type <type>]');
});

test('submission verification 列出旧验证的验证方案；没有的不列，旧 Server 不带这个字段也一样', async () => {
  server.set({ submission: data.plannedSubmission });
  const planned = await run(['submission', 'verification'], env());
  expect(planned.stdout).toContain('\nVerification plan:\n- verification-list.md (text/markdown, 30 bytes): /copies/verification-list.md\n');
  expect(planned.stdout.indexOf('Verification plan:')).toBeGreaterThan(planned.stdout.indexOf('Report:'));
  expect(planned.stdout.indexOf('Verification plan:')).toBeLessThan(planned.stdout.indexOf('Files:'));
  server.set({ submission: { ...data.submission, verificationPlan: null } });
  const none = await run(['submission', 'verification'], env());
  server.set({ submission: data.submission });
  const old = await run(['submission', 'verification'], env());
  expect(none.stdout).not.toContain('Verification plan');
  expect(old.stdout).toBe(none.stdout);
});

let home: ReturnType<typeof tempDir>;
test('经批准的客户端：带 --issue 和 --project 读；不带 --issue 时要它指定', async () => {
  home = tempDir('vb-tree-');
  try {
    const client = { HOME: home.path, VIBENCH_CONFIG_DIR: join(home.path, 'config'), VIBENCH_SERVER: server.url };
    expect((await run(['login', '--server', server.url], client)).code).toBe(0);
    const read = await run(['tree', '--issue', '1', '--full', '--project', 'Example'], client);
    expect(read).toMatchObject({ code: 0, stderr: '' });
    expect(read.stdout).toBe(renderIssueTree(data.treeOf(1, true, null)) + '\n');
    // The client reads every listed version the same way; after -- even a client option is a name.
    for (const [name, version] of listedVersions(read.stdout)) {
      const artifact = await run(['artifact', '--issue', '1', '--version', version, '--project', 'Example', '--', name], client);
      expect([name, artifact.code, artifact.stderr]).toEqual([name, 0, '']);
      expect(artifact.stdout).toContain(`/copies/v${version}/${name}\n`);
    }
    for (const name of ['--project', '--server', '--all', '--json']) {
      const artifact = await run(['artifact', '--issue', '1', '--project', 'Example', '--', name], client);
      expect([name, artifact.code, artifact.stderr]).toEqual([name, 0, '']);
      expect(artifact.stdout).toStartWith(`${name}: version 2 (versions: `);
    }
    const bare = await run(['tree', '--project', 'Example'], client);
    expect(bare.code).toBe(2);
    expect(bare.stderr).toContain('--issue N');
  } finally {
    home.remove();
  }
});
