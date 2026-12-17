import { fixtureItems, fixtureRecord, fixtureStart, type TimelineFixture } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { executionPrompt } from '../src/plan-review.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import type { IssueItem, IssueItemVersion, Item } from '../src/types.ts';
import { defaultPrompts } from './support/prompts.ts';

// check-transcripts tells the sessions of an issue apart by their source (kb/docs/server-api.md
// "name、title、source 与回合数"), never by their place in the list: a session the user added
// (source "manual") starts with what the user wrote, and a session that executes a plan starts with
// that plan and the record of the session that brought it, which need not be the session before it.
// The issue: a planning session, the execution of its V1, a session the user added, then the
// planning session asked again (an earlier session takes messages since the session naming), its V2
// executed by a fourth session whose previous session is the planning one. No claude runs here: the
// server is a stand-in and the records are written by the test.

const PLANNING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000d1';
const EXECUTING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000d2';
const ADDED_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000d3';
const REEXECUTING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000d4';
const TIME = '2026-10-24T10:00:00.000Z';
const FIRST_MESSAGE = '写一个 hello.txt\n';
const AGAIN = '  再规划一次：hello.txt 里写两行。\n';
const PLAN_1 = '# hello\n\n1. 建 hello.txt\n';
const PLAN_2 = '# hello，两行\n\n1. 建 hello.txt，写两行\n';
const PLAN_FILE = '/Users/me/.claude/plans/hello.md';
/** A side agent looking for the summary of a session: its own claude session, in the same directory. */
const SIDE_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000d5';
const LOCATOR_PROMPT = 'Find the summary file this session wrote. Reply with one JSON object only.\n';
/** What the user wrote in the new session dialog: whitespace at both ends, braces the server must not fill in. */
const ADDED_PROMPT = '\n  前面的工作没有达到要求：{{issueId}} 先读前面会话的记录。\n\n修正后自查。 \n';

let claudeDir: string;

beforeEach(() => {
  claudeDir = mkdtempSync(join(tmpdir(), 'vibench-transcript-sources-'));
});

afterEach(() => {
  rmSync(claudeDir, { recursive: true, force: true });
});

function recordAt(claudeSessionId: string, messages: string[], permissionMode = 'default'): string {
  const project = join(claudeDir, 'projects', '-tmp-hello');
  mkdirSync(project, { recursive: true });
  const path = join(project, `${claudeSessionId}.jsonl`);
  const entries = messages.flatMap((content) => [
    { type: 'user', message: { role: 'user', content }, permissionMode },
    {
      type: 'assistant',
      message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'text', text: '好' }] },
    },
  ]);
  writeFileSync(path, entries.map((entry) => JSON.stringify(entry)).join('\n'));
  return path;
}

interface SourcesCase {
  /** The source the added session is listed with. */
  addedSource?: string | undefined;
  /** What claude received as the first message of the added session. */
  addedReceived?: string;
  /** The origin on the first message of the added session as the timeline shows it. */
  addedOrigin?: 'merge' | 'rebase' | undefined;
  /** The record the first message of the fourth session points to; the planning session's by default. */
  reexecutionRecord?: (paths: { planning: string; added: string }) => string;
  /** The --expect text. */
  expected?: string;
  /** A side agent's record in the same claude project directory, which no listed session claims. */
  sideRecord?: boolean;
}

async function checkSources(options: SourcesCase = {}) {
  const planning = recordAt(PLANNING_CLAUDE, [FIRST_MESSAGE, AGAIN], 'plan');
  recordAt(EXECUTING_CLAUDE, [executionPrompt(PLAN_1, planning)], 'bypassPermissions');
  const added = recordAt(ADDED_CLAUDE, ['addedReceived' in options ? options.addedReceived! : ADDED_PROMPT]);
  const reexecution = executionPrompt(PLAN_2, options.reexecutionRecord?.({ planning, added }) ?? planning);
  recordAt(REEXECUTING_CLAUDE, [reexecution], 'bypassPermissions');
  if (options.sideRecord) recordAt(SIDE_CLAUDE, [LOCATOR_PROMPT], 'dontAsk');

  const base = { seq: null, issueItemVersionId: null };
  const message = (sessionId: string, id: number, text: string, origin?: 'merge' | 'rebase'): Item => ({
    ...base,
    sessionId,
    id,
    kind: 'user_message',
    text,
    delivery: 'delivered',
    ...(origin ? { origin } : {}),
  });
  const plan = (id: number, requestId: string, content: string, version: string): Item => ({
    ...base,
    sessionId: 'ses_plan',
    id,
    kind: 'request',
    requestId,
    toolName: 'ExitPlanMode',
    state: 'answered',
    input: { plan: content, planFilePath: PLAN_FILE },
    issueItemVersionId: version,
  });
  const items: Record<string, Item[]> = {
    ses_plan: [
      message('ses_plan', 1, FIRST_MESSAGE),
      plan(2, 'req_p1', PLAN_1, 'iiv_1'),
      message('ses_plan', 5, AGAIN),
      plan(6, 'req_p2', PLAN_2, 'iiv_2'),
    ],
    ses_exec: [message('ses_exec', 3, executionPrompt(PLAN_1, planning))],
    ses_added: [message('ses_added', 4, ADDED_PROMPT, 'addedOrigin' in options ? options.addedOrigin : undefined)],
    ses_exec2: [message('ses_exec2', 7, reexecution)],
  };
  const request = (requestId: string) => ({ kind: 'request' as const, requestId, toolUseId: `toolu_${requestId}` });
  const events: Record<string, TimelineFixture[]> = {
    // Resumed with the message that asked for the second plan: the same claude session, the same record.
    ses_plan: [
      fixtureStart(1, PLANNING_CLAUDE, planning),
      request('req_p1'),
      fixtureStart(5, PLANNING_CLAUDE, planning),
      request('req_p2'),
    ],
    ses_exec: [fixtureStart(1, EXECUTING_CLAUDE, join(claudeDir, 'projects', '-tmp-hello', `${EXECUTING_CLAUDE}.jsonl`))],
    ses_added: [fixtureStart(1, ADDED_CLAUDE, added)],
    ses_exec2: [
      fixtureStart(1, REEXECUTING_CLAUDE, join(claudeDir, 'projects', '-tmp-hello', `${REEXECUTING_CLAUDE}.jsonl`)),
    ],
  };
  const version = (number: number, requestId: string, executionSessionId: string): IssueItemVersion => ({
    id: `iiv_${number}`,
    issueItemId: 'ii_1',
    version: number,
    filePath: PLAN_FILE,
    sessionId: 'ses_plan',
    requestId,
    state: 'executed',
    annotations: [],
    decision: 'execute',
    decidedAt: TIME,
    executionSessionId,
    createdAt: TIME,
    updatedAt: TIME,
  });
  const versions = [version(1, 'req_p1', 'ses_exec'), version(2, 'req_p2', 'ses_exec2')];
  const contents: Record<number, string> = { 1: PLAN_1, 2: PLAN_2 };
  const item: IssueItem = { id: 'ii_1', issueId: 'iss_1', type: 'plan', createdAt: TIME, updatedAt: TIME, versions };
  const sessions = [
    { id: 'ses_plan', name: 'planning', previousSessionId: null, source: 'start', planMode: true, status: 'ended' },
    {
      id: 'ses_exec',
      name: 'execution',
      previousSessionId: 'ses_plan',
      source: 'execute',
      planMode: false,
      status: 'running',
    },
    {
      id: 'ses_added',
      name: 'rework',
      previousSessionId: 'ses_exec',
      ...('addedSource' in options ? { source: options.addedSource } : { source: 'manual' }),
      planMode: false,
      status: 'ended',
    },
    {
      id: 'ses_exec2',
      name: 'execution',
      previousSessionId: 'ses_plan',
      source: 'execute',
      planMode: false,
      status: 'running',
    },
  ];
  const issue = { id: 'iss_1', title: '来源', status: 'running', createdAt: TIME, session: sessions[3], sessions };
  const server = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async (sessionId: string) => fixtureItems(items[sessionId], events[sessionId]),
    sessionRecord: async (sessionId: string) => fixtureRecord(events[sessionId]),
    preview: async () => FIRST_MESSAGE,
    prompts: async () => defaultPrompts(),
    issueItems: async () => [item],
    itemVersion: async (_issueId: string, ref: { version: number }) => ({
      ...versions[ref.version - 1]!,
      content: contents[ref.version]!,
    }),
  };
  const report = await checkTranscripts(server as unknown as Api, {
    agent: 'claude',
    claudeDirs: [claudeDir],
    ...(options.expected === undefined ? {} : { expected: options.expected }),
  });
  return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

const ADDED_FIRST = '收到的第一条消息与用户新建会话时写的第一条消息（时间线上的第一条消息）逐字相同';
const UNKNOWN_SOURCE = '会话 ses_added 的来源是 check-transcripts 认识的（start、execute、merge、rebase、manual、verification、review）';
const SIDE_LISTED = '会话 ses_added 是 Side Agent 找总结的会话（source: summary），不该出现在 Issue 的会话列表里';

describe('check-transcripts：按 source 认出会话', () => {
  it('新建的会话按用户写的第一条消息核对；执行旧规划会话 plan 的会话按那条规划会话的记录核对；全部通过', async () => {
    const report = await checkSources();

    expect(report.failed).toEqual([]);
    expect(report.text).toContain('会话 ses_exec：执行 ses_plan 的 plan（V1，req_p1）');
    expect(report.text).toContain('会话 ses_added：新建会话 rework（接替 ses_exec）');
    expect(report.text).toContain('OK   新建会话 ses_added 的第一条消息是用户写的，不带 origin');
    expect(report.text).toContain(`OK   claude 会话 ${ADDED_CLAUDE} ${ADDED_FIRST}`);
    expect(report.text).toContain('会话 ses_exec2：执行 ses_plan 的 plan（V2，req_p2）');
    expect(report.text).toContain(
      `OK   claude 会话 ${REEXECUTING_CLAUDE} 收到的第一条消息与终端执行 plan 时的第一条消息`,
    );
    expect(report.text).not.toContain('没找到是哪一版');
  });

  it('claude 收到的不是用户写的原文（例如首尾的空白没了）：不通过，列出原文和 claude 收到的', async () => {
    const report = await checkSources({ addedReceived: ADDED_PROMPT.trim() });

    expect(report.failed).toEqual([
      `FAIL claude 会话 ${ADDED_CLAUDE} ${ADDED_FIRST}`,
      'FAIL 时间线上显示已送达的消息，claude 都原样收到了',
    ]);
    expect(report.text).toContain(JSON.stringify(ADDED_PROMPT));
    expect(report.text).toContain(JSON.stringify(ADDED_PROMPT.trim()));
  });

  it('新建会话的第一条消息标着 origin（算成了 Server 代发的）：不通过', async () => {
    const report = await checkSources({ addedOrigin: 'merge' });

    expect(report.failed).toEqual(['FAIL 新建会话 ses_added 的第一条消息是用户写的，不带 origin']);
  });

  it('rebase 会话（source: rebase）按时间线上 origin: rebase 的第一条消息核对', async () => {
    const report = await checkSources({ addedSource: 'rebase', addedOrigin: 'rebase' });

    expect(report.failed).toEqual([]);
    expect(report.text).toContain('会话 ses_added：rebase（接替 ses_exec）');
    expect(report.text).toContain('OK   rebase 会话 ses_added 的第一条消息标着 origin: rebase');
    expect(report.text).toContain(
      `OK   claude 会话 ${ADDED_CLAUDE} 收到的第一条消息与rebase 提示词（时间线上 origin: rebase 的第一条消息）逐字相同`,
    );
  });

  it('给了 --expect：只用来核对 Issue 自己的第一条消息，新建的会话仍按用户写的核对', async () => {
    const report = await checkSources({ expected: FIRST_MESSAGE });

    expect(report.failed).toEqual([]);
    expect(report.text).toContain(`claude 会话 ${PLANNING_CLAUDE} 收到的第一条消息与给定的文本逐字相同`);
    expect(report.text).toContain(`claude 会话 ${ADDED_CLAUDE} ${ADDED_FIRST}`);
  });

  it('执行旧规划会话的 plan，第一条消息指向的是前一条会话（新建的那条）的记录：不通过', async () => {
    const report = await checkSources({ reexecutionRecord: ({ added }) => added });

    expect(report.failed.join('\n')).toContain(
      `claude 会话 ${REEXECUTING_CLAUDE} 收到的第一条消息与终端执行 plan 时的第一条消息`,
    );
    expect(report.failed.join('\n')).not.toContain('ses_added');
  });

  it.each([
    ['不认识的来源', 'future-source'],
    ['没有来源', undefined],
  ])('%s：不通过，不猜这条会话的第一条消息应当是什么；其余会话照常核对', async (_, source) => {
    const report = await checkSources({ addedSource: source });

    expect(report.failed).toEqual([`FAIL ${UNKNOWN_SOURCE}`]);
    expect(report.text).toContain(`来源：${JSON.stringify(source ?? null)}`);
    expect(report.text).not.toContain(`claude 会话 ${ADDED_CLAUDE} 收到的第一条消息`);
    expect(report.text).toContain('OK   时间线上显示已送达的消息，claude 都原样收到了');
  });

  // Side agents' sessions (source "summary", kb/docs/server-api.md "Side Agent 的会话") are the
  // server's own tools: the server leaves them out of issue.sessions, so check-transcripts never
  // lists them, and their records lying next to the issue's are not taken for anything.
  it('Side Agent 找总结的会话（source: summary）出现在 Issue 的会话列表里：不通过，不核对它的消息；其余会话照常核对', async () => {
    const report = await checkSources({ addedSource: 'summary' });

    expect(report.failed).toEqual([`FAIL ${SIDE_LISTED}`]);
    expect(report.text).toContain('---- 会话 ses_added：Side Agent 找总结的会话');
    expect(report.text).not.toContain(`claude 会话 ${ADDED_CLAUDE}`);
    expect(report.text).not.toContain(UNKNOWN_SOURCE);
    expect(report.text).toContain(`OK   claude 会话 ${REEXECUTING_CLAUDE} 收到的第一条消息与终端执行 plan 时的第一条消息`);
  });

  it('Side Agent 的记录和 Issue 的会话在同一个 claude 目录里，但不在会话列表里：不核对它，结果与没有它时相同', async () => {
    const without = await checkSources();
    rmSync(claudeDir, { recursive: true, force: true });
    const report = await checkSources({ sideRecord: true });

    expect(report.failed).toEqual([]);
    expect(report.text).not.toContain(SIDE_CLAUDE);
    expect(report.lines).toEqual(without.lines);
  });
});

it('does not compare Reporter prompts with user messages, even if a report session is supplied', async () => {
  const result = await checkSources({ addedSource: 'report', addedReceived: 'Reporter private instructions' });
  expect(result.failures, result.lines.join('\n')).toBe(0);
  expect(result.lines.join('\n')).toContain('Reporter');
});
