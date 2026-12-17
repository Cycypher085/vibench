// Every command against the fake server, run as a process: what it prints, where, and its exit
// status. Text is for the agent to read; --json prints the data as the server gave it.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { readFile, writeFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import * as data from './support/fixtures.ts';
import { fakeServer, recordingProxy } from './support/fake-server.ts';
import { run, sessionEnv } from './support/run.ts';

let server: ReturnType<typeof fakeServer>;
beforeAll(() => {
  server = fakeServer();
});
afterAll(() => server.stop());
afterEach(() => {
  server.requests.length = 0;
  server.set({
    issue: data.worktreeIssue,
    numberedRoutes: true,
    plans: [data.planOne, data.planTwo],
    cliVersion: '0.1.0',
    agentRoutes: true,
    download: null,
    hang: false,
    recall: true,
    emptyReads: false,
  });
});

const agentRequests = () => server.requests.filter((r) => r.path.startsWith('/agent/'));

describe('vibench issue', () => {
  test('prints the title, status, worktree, and the description and criteria exactly as written', async () => {
    const r = await run(['issue'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toStartWith(
      'Issue #1 (iss_01): Rewrite the login page\n' +
        'Status: running\n' +
        'Workspace: worktree\n' +
        'Task branch: vibench/iss_01\n' +
        'Target branch: master\n' +
        'Working directory: /Users/me/.vibench/worktrees/app/iss_01\n\n',
    );
    expect(r.stdout).toContain('Description:\n' + data.worktreeIssue.description);
    expect(r.stdout).toContain('Additional acceptance requirements:\n' + data.worktreeIssue.extraRequirements);
    expect(r.stdout).toEndWith('\n');
    expect(agentRequests()).toEqual([
      {
        method: 'GET',
        path: '/agent/v1/issue',
        search: '',
        session: data.CREDENTIAL.session,
        authorization: `Bearer ${data.CREDENTIAL.auth}`,
      },
    ]);
  });

  test('a main-branch issue without criteria says so', async () => {
    server.set({ issue: data.mainIssue });
    const r = await run(['issue'], sessionEnv(server.url));
    expect(r.code).toBe(0);
    expect(r.stdout).toStartWith('Issue #2 (iss_02): Fix the typo\nStatus: draft\nWorkspace: main\n\n');
    expect(r.stdout).not.toContain('Task branch');
    expect(r.stdout).toContain('Additional acceptance requirements: none\n');
  });

  test('a worktree issue before its worktree exists', async () => {
    server.set({ issue: { ...data.worktreeIssue, worktree: null } });
    const r = await run(['issue'], sessionEnv(server.url));
    expect(r.stdout).toContain('Workspace: worktree (not created yet)\n');
  });

  test('attachments follow the description: each with its type, size and path on this device, or why it has none', async () => {
    server.set({ issue: data.attachmentIssue });
    const r = await run(['issue'], sessionEnv(server.url));
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(
      'Description:\nMatch ![[design.png]] and see ![[server.log]].\n\n' +
        'Attachments:\n' +
        '- design.png (image/png, 48213 bytes): /Users/me/.vibench/attachments/iss_03/ii_1/design.png\n' +
        '- server.log (text/plain, 912 bytes): unavailable: ENOSPC: no space left on device\n\n' +
        'Additional acceptance requirements: none\n',
    );
  });

  test('no attachments section without attachments, or from a server that does not send them', async () => {
    for (const issue of [{ ...data.mainIssue, attachments: [] }, data.mainIssue]) {
      server.set({ issue });
      const r = await run(['issue'], sessionEnv(server.url));
      expect(r.stdout).not.toContain('Attachments');
      expect(r.stdout).toContain('Description:\n' + data.mainIssue.description + '\n\nAdditional');
    }
  });

  test('--json prints the issue as the server sent it', async () => {
    const r = await run(['issue', '--json'], sessionEnv(server.url));
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(data.worktreeIssue);
  });
});

describe('vibench sessions', () => {
  test('lists every session by number, marking the main one and this one', async () => {
    const r = await run(['sessions'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe(
      'Issue #1 (iss_01): Rewrite the login page\n\n' +
      'Session #1 planning\n' +
        '   title: Plan the login rewrite\n' +
        '   status: ended\n' +
        '   summary: Planned the login rewrite in three steps.\n' +
        '   transcript: /Users/me/.claude/projects/app/aaa.jsonl\n' +
        'Session #2 execution [this session]\n' +
        '   title: Implement the plan\n' +
        '   status: running\n' +
        '   summary: none\n' +
        '   transcript: /Users/me/.claude/projects/app/bbb.jsonl\n' +
        'Session #3 review [main session]\n' +
        '   title: review the diff\n' +
        '   status: starting\n' +
        '   summary: none\n' +
        '   transcript: none\n',
    );
    expect(agentRequests().map((q) => q.path)).toEqual(['/agent/v1/sessions', '/agent/v1/issue']);
  });

  test('--json', async () => {
    const r = await run(['--json', 'sessions'], sessionEnv(server.url));
    expect(JSON.parse(r.stdout)).toEqual(data.sessions);
  });
});

describe('vibench session <n>', () => {
  test('prints its first message exactly, the summary in full, its record and times', async () => {
    const r = await run(['session', '1'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe(
      'Issue #1 (iss_01): Rewrite the login page\n\n' +
      'Session #1 planning\n' +
        'Title: Plan the login rewrite\n' +
        'Status: ended\n' +
        'Created: 2026-10-24T01:00:00.000Z\n' +
        'Started: 2026-10-24T01:00:04.000Z\n' +
        'Ended: 2026-10-24T02:00:00.000Z\n' +
        'Working directory: /Users/me/.vibench/worktrees/app/iss_01\n' +
        'Transcript: /Users/me/.claude/projects/app/aaa.jsonl\n\n' +
        'First message:\n' +
        data.sessionOne.prompt +
        '\n\n' +
        'Turns: 2\n\n' +
        'Last turn (turn 2):\n' +
        '[2026-10-24T01:40:00.000Z] user:\nPlan it again, in smaller steps.\n\n' +
        "Agent's reply:\nHere is the second plan.\n\nStep 1: form\n\n" +
        'Summary: kb/sessions/2026-10-24-login.md (read 2026-10-24T03:00:00.000Z)\n' +
        data.sessionOne.summary!.text,
    );
    expect(agentRequests().map((q) => q.path)).toEqual(['/agent/v1/sessions/1', '/agent/v1/issue']);
  });

  test('marks this session; times not reached yet; no summary looked for', async () => {
    const r = await run(['session', '2'], sessionEnv(server.url));
    expect(r.stdout).toStartWith('Issue #1 (iss_01): Rewrite the login page\n\nSession #2 execution [this session]\n');
    expect(r.stdout).toContain('Started: not yet\nEnded: not yet\n');
    expect(r.stdout).toEndWith('Summary: nobody has looked for one yet\n');
  });

  test('the last turn: the user\'s message as sent (with its origin), and the agent\'s reply or that there is none yet', async () => {
    const r = await run(['session', '2'], sessionEnv(server.url));
    expect(r.stdout).toContain(
      'Turns: 3\n\nLast turn (turn 3):\n[2026-10-24T02:11:00.000Z] user:\n  why this order?  \n\nAgent\'s reply:\nNo reply in this turn yet.\n\nSummary:',
    );
    const { renderSession } = await import('../src/render.ts');
    const sent = { kind: 'user_message', text: 'Continue.', origin: 'auto_resume', at: '2026-10-24T02:10:00.000Z' } as const;
    expect(renderSession({ ...data.sessionTwo, lastTurn: { index: 3, message: sent, reply: { text: 'Done.', at: 'x' } } })).toContain(
      'Last turn (turn 3):\n[2026-10-24T02:10:00.000Z] user (sent by vibench: auto_resume):\nContinue.\n\nAgent\'s reply:\nDone.\n\nSummary:',
    );
  });

  test('one turn: only the reply, the first message is not shown twice; none yet says so', async () => {
    const { renderSession } = await import('../src/render.ts');
    const only = renderSession({ ...data.sessionOne, turns: 1, lastTurn: { index: 1, message: data.turns[0]!.messages[0] as never, reply: { text: 'Planned.', at: 'x' } } });
    expect(only).toContain('\n\nTurns: 1\n\nAgent\'s reply:\nPlanned.\n\nSummary:');
    expect(only).not.toContain('Last turn');
    expect(only.split('Implement the following plan').length).toBe(1);
    expect(renderSession({ ...data.sessionOne, turns: 1, lastTurn: { index: 1, message: data.turns[0]!.messages[0] as never, reply: null } })).toContain(
      '\n\nTurns: 1\n\nAgent\'s reply:\nNo reply in this turn yet.\n\nSummary:',
    );
  });

  test('no message sent: Turns: 0 and nothing else; a server from before turns shows none of it', async () => {
    const { renderSession } = await import('../src/render.ts');
    expect(renderSession({ ...data.sessionOne, turns: 0, lastTurn: null })).toContain('\n\nTurns: 0\n\nSummary:');
    expect(renderSession({ ...data.sessionOne, turns: undefined, lastTurn: undefined })).not.toMatch(/Turns:|Last turn|reply/);
    server.set({ recall: false });
    const old = await run(['session', '2'], sessionEnv(server.url));
    expect(old).toMatchObject({ code: 0, stderr: '' });
    expect(old.stdout).not.toMatch(/Turns:|Last turn|reply/);
    expect(old.stdout).toContain('First message:\nImplement the following plan:');
  });

  test.each([
    [{ status: 'locating' }, 'Summary: being looked for\n'],
    [{ status: 'not_found' }, 'Summary: none found\n'],
    [{ status: 'failed', error: 'device offline' }, 'Summary: looking for it failed: device offline\n'],
  ])('summary %p', async (state, line) => {
    const summary = {
      path: null,
      text: null,
      firstSentence: null,
      truncated: false,
      readAt: null,
      error: null,
      ...state,
    };
    const { renderSession } = await import('../src/render.ts');
    expect(renderSession({ ...data.sessionTwo, summary: summary as never })).toEndWith(line);
  });

  test('a summary cut off says so', async () => {
    const { renderSession } = await import('../src/render.ts');
    const text = renderSession({
      ...data.sessionOne,
      summary: { ...data.sessionOne.summary!, text: 'abc', truncated: true },
    });
    expect(text).toEndWith('abc\n[cut off after 256 KB]\n');
  });

  test('--messages N prints the last N: messages sent to the agent, its text, one line per tool call', async () => {
    const r = await run(['session', '2', '--messages', '3'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe(
      'Issue #1 (iss_01): Rewrite the login page\n\n' +
      'Session #2, last 3 messages:\n\n' +
        '[2026-10-24T02:10:02.000Z] assistant:\nReading the form.\n\nThen the tests.\n\n' +
        '[2026-10-24T02:10:03.000Z] tool Read: src/login/Form.tsx\n\n' +
        '[2026-10-24T02:11:00.000Z] user:\n  why this order?  \n',
    );
    expect(agentRequests().map((q) => q.path + q.search)).toEqual(['/agent/v1/sessions/2/messages?last=3', '/agent/v1/issue']);
  });

  test('a message the server sent says so', async () => {
    const r = await run(['session', '2', '--messages=4'], sessionEnv(server.url));
    expect(r.stdout).toContain('[2026-10-24T02:10:00.000Z] user (sent by vibench: auto_resume):\nContinue.\n');
  });

  test('--json, with and without --messages', async () => {
    expect(JSON.parse((await run(['session', '1', '--json'], sessionEnv(server.url))).stdout)).toEqual(data.sessionOne);
    expect(
      JSON.parse((await run(['session', '2', '--messages', '2', '--json'], sessionEnv(server.url))).stdout),
    ).toEqual(data.messages.slice(-2));
  });
});

describe('vibench session <n> --transcript', () => {
  const turnOne =
    'Turn 1\n' +
    '[2026-10-24T02:00:05.000Z] user (sent by vibench: execute):\nImplement the following plan:\n\n# Login rewrite\n\n' +
    '[2026-10-24T02:00:10.000Z] assistant:\nStarting with the form.\n\n';
  const turnOneEnd = '[2026-10-24T02:00:20.000Z] assistant:\nThe form is done.\n\nTests pass.\n\n';
  const turnTwo =
    'Turn 2\n' +
    '[2026-10-24T02:10:00.000Z] user (sent by vibench: auto_resume):\nContinue.\n\n' +
    '[2026-10-24T02:10:02.000Z] assistant:\nReading the form.\n\nThen the tests.\n\n';
  const turnThree = 'Turn 3\n[2026-10-24T02:11:00.000Z] user:\n  why this order?  \n';

  test('the whole conversation by turn: what was sent, the agent\'s text, and how many tool calls each turn made', async () => {
    const r = await run(['session', '2', '--transcript'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe(
      'Issue #1 (iss_01): Rewrite the login page\n\n' +
      'Session #2, whole conversation: 3 turns\n\n' +
      turnOne + turnOneEnd + 'Tool calls: Bash 3, Read 2, Edit 1\n\n' +
      turnTwo + 'Tool calls: Read 1\n\n' +
      turnThree,
    );
    expect(agentRequests().map((q) => q.path + q.search)).toEqual(['/agent/v1/sessions/2/transcript', '/agent/v1/issue']);
  });

  test('--tools lists every call in one line, in order, between the texts', async () => {
    const r = await run(['session', '2', '--transcript', '--tools', '--turns', '1'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe(
      'Issue #1 (iss_01): Rewrite the login page\n\n' +
      'Session #2, whole conversation: turn 1 of 3\n\n' +
      turnOne +
      '[2026-10-24T02:00:11.000Z] tool Read: src/login/Form.tsx\n' +
      '[2026-10-24T02:00:12.000Z] tool Edit: src/login/Form.tsx\n' +
      '[2026-10-24T02:00:13.000Z] tool Bash: pnpm test\n' +
      '[2026-10-24T02:00:14.000Z] tool Bash: pnpm typecheck\n' +
      '[2026-10-24T02:00:15.000Z] tool Read: src/login/api.ts\n' +
      '[2026-10-24T02:00:16.000Z] tool Bash\n\n' +
      turnOneEnd.trimEnd() + '\n',
    );
    expect(r.stdout).not.toContain('Tool calls:');
  });

  test.each([
    [['--turns', '2'], 'turn 2 of 3', [2]],
    [['--turns=2-3'], 'turns 2-3 of 3', [2, 3]],
    [['--turns', '2-'], 'turns 2-3 of 3', [2, 3]],
    [['--turns', '2-9'], 'turns 2-3 of 3', [2, 3]],
    [['--turns', '3-'], 'turn 3 of 3', [3]],
    [['--turns', '1-1'], 'turn 1 of 3', [1]],
  ])('%p picks the turns, keeps their numbers and says which of how many', async (flags, heading, numbers) => {
    const r = await run(['session', '2', '--transcript', ...flags], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toContain(`Session #2, whole conversation: ${heading}\n\n`);
    expect(Array.from(r.stdout.matchAll(/^Turn \d+$/gm), (match) => match[0])).toEqual(numbers.map((number) => `Turn ${number}`));
  });

  test('a start past the last turn is an error that says how many there are; nothing is printed', async () => {
    const r = await run(['session', '2', '--transcript', '--turns', '4-5'], sessionEnv(server.url));
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('第 4 个回合');
    expect(r.stderr).toContain('一共 3 个回合');
    const json = await run(['session', '2', '--transcript', '--turns', '4', '--json'], sessionEnv(server.url));
    expect(json.code).toBe(1);
  });

  test('--json prints the turns the server gave, only the chosen ones with --turns', async () => {
    const all = await run(['session', '2', '--transcript', '--json'], sessionEnv(server.url));
    expect(JSON.parse(all.stdout)).toEqual(data.turns);
    const some = await run(['session', '2', '--transcript', '--turns', '2-', '--tools', '--json'], sessionEnv(server.url));
    expect(JSON.parse(some.stdout)).toEqual(data.turns.slice(1));
    const other = await run(['session', '2', '--issue', '2', '--transcript', '--json'], sessionEnv(server.url));
    expect(other.code).toBe(0);
    expect(agentRequests().at(-1)!.path).toBe('/agent/v1/issues/2/sessions/2/transcript');
  });

  test('no messages yet; a session that is not there; a server from before turns', async () => {
    server.set({ emptyReads: true });
    const empty = await run(['session', '2', '--transcript'], sessionEnv(server.url));
    expect(empty.stdout).toBe('Issue #1 (iss_01): Rewrite the login page\n\nSession #2 has no messages yet.\n');
    server.set({ emptyReads: false });
    const missing = await run(['session', '9', '--transcript'], sessionEnv(server.url));
    expect(missing.code).toBe(1);
    expect(missing.stderr).not.toContain('Server 版本较旧');
    server.set({ recall: false });
    const old = await run(['session', '2', '--transcript'], sessionEnv(server.url));
    expect(old.code).toBe(1);
    expect(old.stderr).toContain('Server 版本较旧');
  });

  test('the user\'s words come out as they were written', async () => {
    const { renderTranscript } = await import('../src/render.ts');
    const text = '\n  keep   the spaces\n\n\n';
    const out = renderTranscript(1, [{ index: 1, messages: [{ kind: 'user_message', text, at: 'x' }] }], 1, false);
    expect(out).toContain(`[x] user:\n${text}`);
  });
});

describe('vibench plan', () => {
  test('prints the latest version and every version with its annotations, comment and decision', async () => {
    const r = await run(['plan'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe(
      'Issue #1 (iss_01): Rewrite the login page\n\n' +
      'Plan version 2 (latest; versions: 1, 2)\n' +
        'State: executed\n' +
        `${data.planTwo.content.length} characters · 4 lines\n\n` +
        'Versions:\n' +
        'v1 · revised · from session #1 · created 2026-10-24T01:20:00.000Z · revise decided 2026-10-24T01:30:00.000Z\n' +
        '  Comment: Smaller steps, please.\n' +
        '  Annotation 1:\n' +
        '    > Step 2: drop the old URL\n' +
        '    Keep it.\n' +
        '  Annotation 2:\n' +
        '    > Step 3: tests\n' +
        '    > last\n' +
        'v2 · executed · from session #1 · created 2026-10-24T01:50:00.000Z · execute decided 2026-10-24T01:59:00.000Z\n' +
        '  No annotations.\n' +
        'Read the full text with vibench plan show; download a copy to edit with vibench plan download.\n',
    );
    expect(r.stdout).not.toContain(data.planTwo.content);
    expect(r.stdout).not.toContain('File:');
    expect(r.stdout).not.toContain('/Users/');
    expect(agentRequests().map((q) => q.path + q.search)).toEqual(['/agent/v1/plan', '/agent/v1/issue']);
  });

  test('--version N asks for that version', async () => {
    const r = await run(['plan', '--version', '1'], sessionEnv(server.url));
    expect(r.code).toBe(0);
    expect(r.stdout).toStartWith(
      'Issue #1 (iss_01): Rewrite the login page\n\n' +
      'Plan version 1 (versions: 1, 2)\nState: revised\n',
    );
    expect(agentRequests().map((q) => q.path + q.search)).toEqual(['/agent/v1/plan?version=1', '/agent/v1/issue']);
  });

  test('--json', async () => {
    expect(JSON.parse((await run(['plan', '--version=1', '--json'], sessionEnv(server.url))).stdout)).toEqual(
      data.planOne,
    );
  });
});

describe('errors go to stderr with a non-zero exit', () => {
  test('outside a session: only usable in a session vibench started, and why Codex may hide the variables', async () => {
    const r = await run(['issue'], {});
    expect(r.code).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('这个命令只能在 Vibench 启动的会话里使用');
    expect(r.stderr).toContain('VIBENCH_URL、VIBENCH_SESSION、VIBENCH_SESSION_AUTH');
    expect(r.stderr).toContain('shell_environment_policy');
    expect(server.requests).toEqual([]);
  });

  test('names only the variables that are missing', async () => {
    const r = await run(['issue'], { VIBENCH_URL: server.url, VIBENCH_SESSION: data.CREDENTIAL.session });
    expect(r.code).not.toBe(0);
    expect(r.stderr).toContain('这个命令只能在 Vibench 启动的会话里使用');
    expect(r.stderr).toContain('VIBENCH_SESSION_AUTH');
    expect(r.stderr).not.toContain('VIBENCH_URL、');
  });

  test('a credential the server does not take', async () => {
    const r = await run(['issue'], { ...sessionEnv(server.url), VIBENCH_SESSION_AUTH: 'forged' });
    expect(r.code).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('invalid_agent_credential');
  });

  test('the server cannot be reached: its address and the raw error', async () => {
    const closed = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('') });
    const url = `http://127.0.0.1:${closed.port}`;
    closed.stop(true);
    const r = await run(['sessions'], sessionEnv(url));
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('连不上 Vibench Server');
    expect(r.stderr).toContain(`${url}/agent/v1/sessions`);
    expect(r.stderr.split('：').length).toBeGreaterThan(2);
  });

  test('a session number that does not exist', async () => {
    const r = await run(['session', '9'], sessionEnv(server.url));
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('没有第 9 条会话');
  });

  test('a plan version that does not exist, and an issue without a plan', async () => {
    const missing = await run(['plan', '--version', '7'], sessionEnv(server.url));
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('plan 没有第 7 版');
    server.set({ plans: [] });
    const none = await run(['plan'], sessionEnv(server.url));
    expect(none.code).toBe(1);
    expect(none.stderr).toContain('这个 Issue 还没有 plan');
  });

  test('a server from before the command line: older server', async () => {
    server.set({ agentRoutes: false });
    const r = await run(['issue'], sessionEnv(server.url));
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('Server 版本较旧');
  });

  test.each([
    [['nope']],
    [['session']],
    [['session', 'abc']],
    [['session', '0']],
    [['session', '1', '--messages']],
    [['session', '1', '--messages', '0']],
    [['session', '1', '--messages', '201']],
    [['issue', '--messages', '3']],
    [['plan', '--version']],
    [['plan', '--version', 'x']],
    [['issue', '--verbose']],
    [['issue', 'extra']],
  ])('usage error %p: exit 2 before asking the server', async (args) => {
    const r = await run(args, sessionEnv(server.url));
    expect(r.code).toBe(2);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('vibench --help');
    expect(server.requests).toEqual([]);
  });
});

describe('without a session', () => {
  test('--version prints the version from package.json', async () => {
    const r = await run(['--version'], {});
    expect(r).toEqual({ code: 0, stdout: pkg.version + '\n', stderr: '' });
  });

  test.each([[['--help']], [['-h']], [['help']], [[]]])('%p prints the commands', async (args) => {
    const r = await run(args, {});
    expect(r.code).toBe(0);
    for (const command of [
      'vibench issue',
      'vibench sessions',
      'vibench session <n>',
      '--messages <N>',
      'vibench plan',
      '--json',
    ])
      expect(r.stdout).toContain(command);
  });
});

describe('the connection', () => {
  test('goes straight to the server even with proxy variables set, as claude sets them', async () => {
    const proxy = await recordingProxy();
    try {
      const env = {
        ...sessionEnv(server.url),
        HTTP_PROXY: proxy.url,
        HTTPS_PROXY: proxy.url,
        http_proxy: proxy.url,
        https_proxy: proxy.url,
        ALL_PROXY: proxy.url,
        NO_PROXY: '',
        no_proxy: '',
      };
      const r = await run(['issue'], env);
      expect(r).toMatchObject({ code: 0, stderr: '' });
      expect(proxy.connections).toEqual([]);
      expect(agentRequests()).toHaveLength(1);
    } finally {
      proxy.stop();
    }
  });

  test('from source, a newer version on the server is not installed', async () => {
    server.set({ cliVersion: '99.0.0', download: { bytes: new Uint8Array([1, 2, 3]) } });
    const r = await run(['issue'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(server.downloads).toBe(0);
  });

  test('a trailing slash on the server address', async () => {
    const r = await run(['issue'], sessionEnv(server.url + '/'));
    expect(r.code).toBe(0);
    expect(agentRequests().map((q) => q.path)).toEqual(['/agent/v1/issue']);
  });
});


describe('项目内 Issue 序号', () => {
  test('列表、按号读取、会话和 plan 都清楚标出目标', async () => {
    const list = await run(['issues'], sessionEnv(server.url));
    expect(list.code).toBe(0);
    expect(list.stdout).toContain('Issue #1');
    expect(list.stdout).toContain('[this issue]');
    for (const n of ['2', '#2']) {
      const issue = await run(['issue', n], sessionEnv(server.url));
      expect(issue.code).toBe(0);
      expect(issue.stdout).toStartWith('Issue #2 (iss_02): Fix the typo');
      for (const args of [['sessions'], ['session', '1'], ['session', '1', '--messages', '2'], ['plan']]) {
        const read = await run([...args, '--issue', n], sessionEnv(server.url));
        expect(read.code).toBe(0);
        expect(read.stdout).toStartWith('Issue #2 (iss_02): Fix the typo');
      }
    }
    const missing = await run(['issue', '99'], sessionEnv(server.url));
    expect(missing.code).toBe(1);
    expect(missing.stderr).toContain('这个项目没有 #99');
    expect(missing.stderr).not.toContain('Server 版本较旧');
  });
  test('非法序号和写命令带 --issue 在本地拒绝', async () => {
    for (const n of ['0', '-1', '1.2', 'abc', '#0', '9007199254740992']) {
      expect((await run(['issue', n], sessionEnv(server.url))).code).toBe(2);
      expect((await run(['sessions', '--issue', n], sessionEnv(server.url))).code).toBe(2);
    }
    for (const args of [['report', '--verification', 'none', '--conclusion', 'x']]) {
      expect((await run([...args, '--issue', '2'], sessionEnv(server.url))).code).toBe(2);
    }
    expect(agentRequests()).toHaveLength(0);
  });
  test('旧 Server 拒绝新路径，旧 issue 没有 number 仍可读', async () => {
    server.set({ numberedRoutes: false });
    const read = await run(['issue', '2'], sessionEnv(server.url));
    expect(read.code).toBe(1);
    expect(read.stderr).toContain('Server 版本较旧');
    const { number, dependsOn, ...legacy } = data.worktreeIssue;
    server.set({ issue: legacy as typeof data.worktreeIssue });
    const own = await run(['issue'], sessionEnv(server.url));
    expect(own.code).toBe(0);
    expect(own.stdout).toStartWith('Issue iss_01: Rewrite the login page');
  });
});

test('issue dependencies include project numbers, statuses and original titles', async () => {
  const dependsOn = [{ number: 3, title: '  upstream title  ', status: 'done' as const }];
  server.set({ issue: { ...data.worktreeIssue, dependsOn } });
  const result = await run(['issue'], sessionEnv(server.url));
  expect(result.code).toBe(0);
  expect(result.stdout).toContain('Depends on: #3   upstream title   (done)');
  const json = await run(['issue', '--json'], sessionEnv(server.url));
  expect(JSON.parse(json.stdout).dependsOn).toEqual(dependsOn);
});


describe('plan show and download', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-plan-download-'));
  const path = `${dir}/issues/iss_01/plan.md`;
  afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

  test('show preserves whitespace and supports version, issue and JSON', async () => {
    const plan = { ...data.planOne, content: '  # 原文\n\n尾部  ' };
    server.set({ plans: [plan, data.planTwo] });
    const result = await run(['plan', 'show', '--version', '1', '--issue', '2'], sessionEnv(server.url));
    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(result.stdout).toBe('Issue #2 (iss_02): Fix the typo\n\nPlan version 1 (versions: 1, 2)\n' + plan.content + '\n');
    expect(JSON.parse((await run(['plan', 'show', '--version=1', '--issue=2', '--json'], sessionEnv(server.url))).stdout)).toEqual(plan);
  });

  test('download creates directories, preserves identical files, replaces saved versions and protects edits', async () => {
    server.set({ plans: [data.planOne, { ...data.planTwo, downloadPath: path }] });
    const download = (...flags: string[]) => run(['plan', 'download', ...flags], sessionEnv(server.url));
    const first = await download('--issue=2', '--version=2', '--json');
    expect(first.code).toBe(0);
    expect(JSON.parse(first.stdout)).toEqual({ path, version: 2, written: true });
    expect(await readFile(path, 'utf8')).toBe(data.planTwo.content);
    const before = await stat(path);
    const same = await download();
    expect(same.stdout).toContain('already there');
    expect((await stat(path)).mtimeMs).toBe(before.mtimeMs);
    expect(JSON.parse((await download('--json')).stdout)).toEqual({ path, version: 2, written: false });
    await writeFile(path, data.planOne.content);
    expect((await download()).stdout).toContain(`Plan version 2 (${data.planTwo.content.length} characters) → ${path}`);
    expect(await readFile(path, 'utf8')).toBe(data.planTwo.content);
    await writeFile(path, 'unsubmitted edits');
    const refused = await download();
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain('还没交成版本的改动');
    expect(refused.stderr).toContain('--force');
    expect(await readFile(path, 'utf8')).toBe('unsubmitted edits');
    expect((await download('--force')).code).toBe(0);
    expect(await readFile(path, 'utf8')).toBe(data.planTwo.content);
  });

  test('missing device home refuses download but show still works', async () => {
    server.set({ plans: [{ ...data.planTwo, downloadPath: null }] });
    const result = await run(['plan', 'download'], sessionEnv(server.url));
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('没有上报 Vibench 根目录');
    expect(result.stderr).toContain('plan show');
    expect((await run(['plan', 'show'], sessionEnv(server.url))).code).toBe(0);
  });
});

describe('vibench comments and comment', () => {
  test('comments prints one block per comment with the text exactly as written', async () => {
    const r = await run(['comments', '--issue', '2'], sessionEnv(server.url));
    expect(r).toMatchObject({ code: 0, stderr: '' });
    expect(r.stdout).toBe(
      '2026-11-09T00:00:00Z you, when cancelling:\n  keep the blanks\nsecond line\n\n' +
        '2026-11-09T01:00:00Z agent in #12, session #3 "执行":\nno trailing newline\n\n' +
        '2026-11-09T02:00:00Z agent in #12, session "执行":\ndeleted session\n',
    );
    expect(agentRequests().map((r) => r.path)).toEqual(['/agent/v1/issues/2/comments']);
    const own = await run(['comments', '--json'], sessionEnv(server.url));
    expect(JSON.parse(own.stdout)).toEqual(data.comments);
  });

  test('comments says so when there are none', async () => {
    server.set({ emptyReads: true });
    try {
      expect((await run(['comments'], sessionEnv(server.url))).stdout).toBe('No comments.\n');
    } finally { server.set({ emptyReads: false }); }
  });

  test('comment posts the text as JSON, untouched, and says where it went', async () => {
    server.comments.length = 0;
    const text = '  --keep\nthis  ';
    const r = await run(['comment', '--issue', '2', `--text=${text}`], sessionEnv(server.url));
    expect(r).toEqual({ code: 0, stdout: 'Comment added to #2.\n', stderr: '' });
    expect(server.comments).toEqual([{ issue: 2, body: JSON.stringify({ text }), contentType: 'application/json' }]);
    const json = await run(['comment', '--issue', '2', '--text', 'x', '--json'], sessionEnv(server.url));
    expect(JSON.parse(json.stdout)).toMatchObject({ text: 'x', author: { type: 'agent' } });
  });

  test('comment with a bad argument fails locally with exit 2 and sends nothing', async () => {
    for (const args of [['--text', 'x'], ['--issue', '2'], ['--issue', '2', '--text', '  ']]) {
      const r = await run(['comment', ...args], sessionEnv(server.url));
      expect(r.code).toBe(2);
    }
    expect(agentRequests()).toEqual([]);
  });

  test('the server refusing a comment is reported with its code', async () => {
    server.set({ commentRefusal: { status: 403, code: 'comment_not_allowed', message: '只有做事的会话能写评论' } });
    try {
      const r = await run(['comment', '--issue', '2', '--text', 'x'], sessionEnv(server.url));
      expect(r.code).toBe(1);
      expect(r.stderr).toContain('comment_not_allowed');
    } finally { server.set({ commentRefusal: null }); }
  });

  test('comment on a server from before comments says the server is old', async () => {
    const old = fakeServer({ commentRefusal: { status: 404, code: 'not_found', message: '接口不存在' } });
    try {
      const r = await run(['comment', '--issue', '2', '--text', 'x'], sessionEnv(old.url));
      expect(r.code).toBe(1); expect(r.stderr).toContain('Server 版本较旧');
    } finally { old.stop(); }
  });

  test('issue shows the comment count only when there are comments', async () => {
    server.set({ issue: { ...data.worktreeIssue, comments: 2 } });
    expect((await run(['issue'], sessionEnv(server.url))).stdout).toContain('Comments: 2 — vibench comments --issue 1\n');
    server.set({ issue: { ...data.worktreeIssue, comments: 0 } });
    expect((await run(['issue'], sessionEnv(server.url))).stdout).not.toContain('Comments:');
    server.set({ issue: data.worktreeIssue });
    expect((await run(['issue'], sessionEnv(server.url))).stdout).not.toContain('Comments:');
  });
});
