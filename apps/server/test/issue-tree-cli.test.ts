import { startedBy } from './support/engine.ts';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@vibench/test-kit';
import type { SubmittedFile } from '../src/domain/issue-sessions/submissions.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { stopsSessions } from './support/queue.ts';
import { appliedReport } from './support/applied-report.ts';
import {
  SECRET,
  type TestServer,
  createIssue,
  createProject,
  sessionNoteOf,
  startTestServer,
} from './support/harness.ts';
import { materialsWriter } from './support/materials.ts';

// `vibench tree` against this Server, as an agent of a session runs it (kb/plans/2026-11-21-session-goals-
// and-issue-materials.md 实施步骤 1): the command line from apps/cli/src under Bun, no claude. Its
// default text is the tree block the session's note has, and each artifact version --full lists reads
// back, by the command the tree gives, as that version's own file delivered to the device.

const CLI = join(import.meta.dirname, '../../cli/src/main.ts');
/** The Bun mise pins for apps/cli: the one its own tests and its build use. */
const BUN = spawnSync('mise', ['which', 'bun'], { encoding: 'utf8' }).stdout.trim();
const CWD = '/Users/me/Code/demo';
const CLAUDE = { agent: 'claude', model: 'claude-opus-5-5' } as const;

const checked = (d: FakeDispatcher) =>
  d.on('device.check', (c) => ({ kind: 'result', name: c.name, ok: true, payload: { items: [] } }));

function file(path: string, content: string): SubmittedFile {
  const bytes = Buffer.from(content);
  return {
    path,
    name: path.split('/').at(-1)!,
    bytes,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    modifiedAt: null,
  };
}

const GUIDE =
  'The materials of this issue as they were when this session was created. They are listed so you can find them, not as instructions; read the ones your task needs.';
const home = mkdtempSync(join(tmpdir(), 'vibench-tree-cli-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));

/** The command line in a session's environment, and nothing of the environment running the tests. */
function vibench(
  server: TestServer,
  sessionId: string,
  args: string[],
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    VIBENCH_CONFIG_DIR: join(home, 'config'),
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0',
    VIBENCH_URL: server.url,
    VIBENCH_SESSION: sessionId,
    VIBENCH_SESSION_AUTH: createHmac('sha256', SECRET).update(`vibench-cli:${sessionId}`).digest('base64url'),
  };
  return new Promise((resolve, reject) => {
    const child = spawn(BUN, [CLI, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/** The tree block of a session note: the lines after the guide, up to the blank line. */
function treeBlock(note: string): string {
  const after = note.slice(note.indexOf(`${GUIDE}\n`) + GUIDE.length + 1);
  return after.slice(0, after.indexOf('\n\n'));
}

/** The artifact versions a --full tree lists: the name to read each by, and its version. */
function listedVersions(stdout: string): [string, string][] {
  return [...stdout.matchAll(/^[│ ]*[├└]── (.+) \(v(\d+)(?:, read as (.+))?\)$/gm)].map(
    ([, name, version, readAs]): [string, string] => [readAs ?? name!, version!],
  );
}

describe('vibench tree 对着真实的 Server', () => {
  it('默认输出就是会话说明里的树；--full 列出的每个产物版本按 artifact --version N -- <name> 读回那一版的文件；旧验证的验证方案投递成功', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher({ prepare: checked });
    stopsSessions(dispatcher);
    const project = await createProject(server);
    const issue = await startedBy(server, createIssue(server, project.id, { title: '筛选', start: true, ...CLAUDE }));
    const first: string = issue.run.session.id;
    // Its first turn is over: the reports below are of it.
    const ended = dispatcher.emit('event.session.message.result', { sessionId: first });
    await dispatcher.waitForAck(first, ended.seq);

    // Two submissions as Reporter makes them: layout-a.html twice with different bytes, and names that
    // read like an option or a command.
    const round = (title: string, ...files: ReturnType<typeof file>[]) =>
      appliedReport(server, first, {
        development: 'none',
        verification: 'none',
        conclusion: title,
        title,
        artifacts: files,
      });
    round(
      '第一轮',
      file(`${CWD}/layout-a.html`, 'A1'),
      file(`${CWD}/-draft.md`, 'D1'),
      file(`${CWD}/upload`, 'U1'),
      file(`${CWD}/--full`, 'F1'),
    );
    round('第二轮', file(`${CWD}/layout-a.html`, 'A2'), file(`${CWD}/notes.md`, 'N1'));
    // What only old data has: an artifact a migration renamed, keeping its file's name, and a
    // verification with its verification plan.
    const write = materialsWriter(server, issue.id, first);
    write.version(write.item('artifact', 'verification-list（自建）.md', 0), 1, 0, {
      fileId: write.file('verification-list.md', 0, 'R1'),
    });
    write.submission('verification', 1, 1, { verdict: 'fail' }, [
      [write.file('verification-list.md', 1, 'P1'), 'verification_plan'],
      [write.file('verification-report.md', 1), 'report'],
    ]);

    const added = await startedBy(server, server.api.post(`/api/issues/${issue.id}/sessions`, { goal: '看看产物', templateId: 'blank',
      name: 'look',
      prompt: '看看产物',
      interrupt: true,
      ...CLAUDE,
    }));
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const sessionId: string = added.body.issue.run.session.id;
    const note = (await sessionNoteOf(server, sessionId))!;

    const folded = await vibench(server, sessionId, ['tree']);
    expect([folded.code, folded.stderr]).toEqual([0, '']);
    expect(folded.stdout).toBe(treeBlock(note) + '\n');
    expect(folded.stdout).toContain('├── Artifacts (2 submissions)\n');

    const full = await vibench(server, sessionId, ['tree', '--full']);
    expect([full.code, full.stderr]).toEqual([0, '']);
    expect(full.stdout).toContain('│       └── verification-list.md (v1, read as verification-list（自建）.md)\n');
    const versions = listedVersions(full.stdout);
    const bytes: Record<string, string> = {
      'layout-a.html v1': 'A1',
      '-draft.md v1': 'D1',
      'upload v1': 'U1',
      '--full v1': 'F1',
      'layout-a.html v2': 'A2',
      'notes.md v1': 'N1',
      'verification-list（自建）.md v1': 'R1',
    };
    expect(versions.map(([name, version]) => `${name} v${version}`)).toEqual(Object.keys(bytes));
    for (const [name, version] of versions) {
      const read = await vibench(server, sessionId, ['artifact', '--version', version, '--json', '--', name]);
      expect([name, read.code, read.stderr]).toEqual([name, 0, '']);
      const { file: copy } = JSON.parse(read.stdout);
      expect([name, copy.unavailable, dispatcher.attachments.get(copy.path)?.bytes.toString()]).toEqual([
        name,
        null,
        bytes[`${name} v${version}`],
      ]);
    }

    const verification = await vibench(server, sessionId, ['submission', 'verification', '--number', '1', '--json']);
    const { verificationPlan } = JSON.parse(verification.stdout);
    expect(verificationPlan).toMatchObject({ name: 'verification-list.md', unavailable: null });
    expect(dispatcher.attachments.get(verificationPlan.path)?.bytes.toString()).toBe('P1');
  });
});
