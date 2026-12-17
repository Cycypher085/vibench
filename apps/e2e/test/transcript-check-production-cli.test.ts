import { fixtureItems, fixtureRecord, fixtureStart } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import { projectDirName } from '../src/transcript.ts';
import type { Item } from '../src/types.ts';

// KI-94: the stack's claude runs with the user's own HOME (its wrapper puts it back for the login), so
// a command an Agent writes itself with ~/.vibench/bin/vibench runs the production command line, which
// upgrades itself to the version under test. The session note points at the run's own copy; the last
// part of check-transcripts goes through every command in every claude record of the run (the issue's
// sessions, the Reporter's, the sub-agents') and fails on one that names the production command line.
// No claude runs here: the server is a stand-in, the records are written by the test, and the
// production home is a path of the test.

const CLAUDE_SESSION = '9a4b0c1d-0000-4000-8000-000000000001';
const REPORTER_SESSION = '9a4b0c1d-0000-4000-8000-000000000002';
const FIRST_MESSAGE = '读一下 Issue。';
const PRODUCTION = '/Users/me/.vibench';
const SECTION = '正式的命令行（KI-94）';
const OK_LINE = `OK   没有一条命令用正式的命令行 ${PRODUCTION}/bin/vibench（含 ~、$HOME 的写法）`;
const FAIL_LINE = `FAIL 没有一条命令用正式的命令行 ${PRODUCTION}/bin/vibench（含 ~、$HOME 的写法）`;

let dir: string;
let runRoot: string;
let claudeDir: string;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-transcript-production-cli-')));
  runRoot = join(dir, 'run');
  claudeDir = join(dir, 'claude');
  mkdirSync(runRoot);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** The run's own command line, as the session note gives it. */
const runCli = () => join(runRoot, 'vibench-home', 'bin', 'vibench');

const userMessage = (content: string) => ({ type: 'user', message: { role: 'user', content } });
const toolCall = (name: string, input: Record<string, unknown>, sidechain = false) => ({
  type: 'assistant',
  ...(sidechain ? { isSidechain: true } : {}),
  message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'tool_use', id: 'toolu_1', name, input }] },
});
const bash = (command: string, sidechain = false) => toolCall('Bash', { command, description: 'x' }, sidechain);
const answer = (text: string) => ({
  type: 'assistant',
  message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'text', text }] },
});

/** A record of claude's, in the project directory of a working directory. */
function writeRecord(cwd: string, file: string, entries: unknown[]): void {
  const path = join(claudeDir, 'projects', projectDirName(cwd), file);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, entries.map((entry) => JSON.stringify(entry)).join('\n'));
}

/** The issue's session: its first message, then these entries. */
function writeSession(entries: unknown[]): void {
  writeRecord(join(runRoot, 'repos', 'demo'), `${CLAUDE_SESSION}.jsonl`, [userMessage(FIRST_MESSAGE), ...entries]);
}

/** A server holding one issue with one started session. Reporter sessions are not among an issue's sessions. */
function server(): Api {
  const items: Item[] = [
    {
      sessionId: 'ses_1',
      seq: null,
      issueItemVersionId: null,
      id: 1,
      kind: 'user_message',
      text: FIRST_MESSAGE,
      delivery: 'delivered',
    },
  ];
  const issue = {
    id: 'iss_1',
    title: 'cli',
    status: 'running',
    createdAt: '2026-11-13T10:00:00.000Z',
    session: { id: 'ses_1', source: 'start' },
  };
  return {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async () => fixtureItems(items, [fixtureStart(1, CLAUDE_SESSION)]),
    sessionRecord: async () => fixtureRecord([fixtureStart(1, CLAUDE_SESSION)]),
    preview: async () => FIRST_MESSAGE,
    issueItems: async () => [],
  } as unknown as Api;
}

async function check(options: { runRoot?: string; agent?: 'claude' | 'codex' } = { runRoot }) {
  const report = await checkTranscripts(server(), {
    agent: options.agent ?? 'claude',
    claudeDirs: [claudeDir],
    runRoot: options.runRoot,
    productionHome: PRODUCTION,
  });
  const text = report.lines.join('\n');
  return { ...report, text, failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

it('会话照说明用本次运行的命令行：通过；dev 的 ~/.vibench.dev、正式目录里别的文件、只在回复里提到的都不算', async () => {
  writeSession([
    bash(`${runCli()} issue`),
    bash(`"${runCli()}" artifacts`),
    bash('~/.vibench.dev/bin/vibench --version'),
    bash('ls ~/.vibench/bin/vibench-dispatcher'),
    answer('说明里的命令行不是 ~/.vibench/bin/vibench，我用了说明里的那个。'),
  ]);
  const report = await check();
  expect(report.failed).toEqual([]);
  expect(report.text).toContain(`== ${SECTION}`);
  expect(report.text).toContain('本次运行的 claude 记录 1 份');
  expect(report.text).toContain('命令 4 条');
  expect(report.text).toContain(OK_LINE);
});

it.each([
  ['~/.vibench/bin/vibench issue'],
  ['$HOME/.vibench/bin/vibench report --help'],
  ['cd /tmp && "${HOME}/.vibench/bin/vibench" issue'],
  [`${PRODUCTION}/bin/vibench --version`],
  [`'${PRODUCTION}/bin/vibench'`],
])('Agent 自己写正式的命令行：不通过，列出命令和记录（%s）', async (command) => {
  writeSession([bash(`${runCli()} issue`), bash(command)]);
  const report = await check();
  expect(report.failed).toEqual([FAIL_LINE]);
  expect(report.text).toContain(`${CLAUDE_SESSION}.jsonl 的 Bash：${command}`);
});

it('Reporter 的记录不在 Issue 的会话里，也扫：它写了正式的命令行就不通过', async () => {
  writeSession([bash(`${runCli()} issue`)]);
  writeRecord(join(runRoot, 'repos', 'demo'), `${REPORTER_SESSION}.jsonl`, [
    userMessage('Reporter prompt'),
    bash('~/.vibench/bin/vibench report --development done'),
  ]);
  const report = await check();
  expect(report.text).toContain('本次运行的 claude 记录 2 份');
  expect(report.failed).toEqual([FAIL_LINE]);
  expect(report.text).toContain(`${REPORTER_SESSION}.jsonl 的 Bash：~/.vibench/bin/vibench report --development done`);
});

it('子 Agent 的调用也算：单独的 subagents 记录和主记录里的 sidechain', async () => {
  writeSession([bash('~/.vibench/bin/vibench issue', true)]);
  writeRecord(join(runRoot, 'repos', 'demo'), join(CLAUDE_SESSION, 'subagents', 'agent-a1.jsonl'), [
    userMessage('look it up'),
    bash('$HOME/.vibench/bin/vibench artifacts', true),
  ]);
  const report = await check();
  expect(report.failed).toEqual([FAIL_LINE]);
  expect(report.text).toContain(`${CLAUDE_SESSION}.jsonl 的 Bash：~/.vibench/bin/vibench issue`);
  expect(report.text).toContain('agent-a1.jsonl 的 Bash：$HOME/.vibench/bin/vibench artifacts');
});

it('别的工具里带 command 的也查（例如 Monitor）', async () => {
  writeSession([toolCall('Monitor', { command: '~/.vibench/bin/vibench issue', until: 'done' })]);
  const report = await check();
  expect(report.failed).toEqual([FAIL_LINE]);
  expect(report.text).toContain('的 Monitor：~/.vibench/bin/vibench issue');
});

it('只扫本次运行目录下的记录：别的目录里的会话写了也不算', async () => {
  writeSession([bash(`${runCli()} issue`)]);
  writeRecord(join(dir, 'other-run', 'repos', 'demo'), 'b0000000-0000-4000-8000-000000000009.jsonl', [
    bash('~/.vibench/bin/vibench issue'),
  ]);
  const report = await check();
  expect(report.failed).toEqual([]);
  expect(report.text).toContain('本次运行的 claude 记录 1 份');
});

it('没给运行目录（自动 e2e 的调用）或核对 Codex 时没有这一项', async () => {
  writeSession([bash('~/.vibench/bin/vibench issue')]);
  for (const options of [{}, { runRoot, agent: 'codex' as const }]) {
    const report = await check(options);
    expect(report.text).not.toContain(SECTION);
  }
});
