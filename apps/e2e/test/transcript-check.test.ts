import { fixtureItems, fixtureRecord, fixtureStart, type TimelineFixture } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import { composeReply } from '@vibench/prompts';
import { executionPrompt } from '../src/plan-review.ts';
import type { IssueItem, IssueItemVersion, Item, PlanReview, QuestionSubmission } from '../src/types.ts';
import { givenAnswers, listedQuestions } from '../src/answers.ts';
import { defaultPrompts } from './support/prompts.ts';

// check-transcripts on answered questions: what claude received for a question, taken from
// claude's own record, against what the timeline says the user answered. No claude runs here:
// the server is a stand-in and the record is written by the test, in the shape Claude Code
// 2.1.283 writes it (the texts are the ones measured in kb/docs/claude-code-behavior.md E13–E15).

const CLAUDE_SESSION = '0b1c2d3e-0000-4000-8000-000000000001';
const TOOL_USE = 'toolu_question_1';
const FIRST_MESSAGE = '问我三个问题';

const QUESTIONS = [
  { question: '函数命名用哪种风格？', multiSelect: false, options: [{ label: 'camelCase' }, { label: 'snake_case' }] },
  {
    question: '提交前要跑哪些检查？',
    multiSelect: true,
    options: [{ label: '单元测试' }, { label: '类型检查' }, { label: 'lint' }],
  },
  { question: '缩进用什么？', multiSelect: false, options: [{ label: '2 个空格' }, { label: '4 个空格' }] },
];

const OWN = '  两种都行，\n和文件里已有的保持一致 ';
const COMMENT = '\n先别急着定，\n看完现有的代码再问。  ';

const ALLOWED: QuestionSubmission = {
  answers: [
    { question: 0, labels: [], custom: OWN },
    { question: 1, labels: ['单元测试', '类型检查'] },
  ],
};
const ALLOWED_RESULT = `The user answered: "函数命名用哪种风格？"="${OWN}", "提交前要跑哪些检查？"="单元测试, 类型检查". Read the answers carefully — they may request clarification, changes, or that you not proceed — and follow what they actually say.`;

const DENIED: QuestionSubmission = { answers: [{ question: 1, labels: ['lint'] }], comment: COMMENT };
/** The rejection with the comment and every question with its answer, in the package's format. */
const DENIED_RESULT = composeReply({
  kind: 'answers',
  agent: 'claude',
  detached: false,
  questions: listedQuestions(QUESTIONS),
  answers: { ...givenAnswers(DENIED), comment: COMMENT },
});
/** The third question, not answered, as the list marks it: its two lines in the package's list. */
const UNANSWERED_INDENT = DENIED_RESULT.slice(DENIED_RESULT.indexOf(`- "${QUESTIONS[2]!.question}"`)).split('\n').slice(0, 2).join('\n');

let claudeDir: string;

beforeEach(() => {
  claudeDir = mkdtempSync(join(tmpdir(), 'vibench-transcript-check-'));
});

afterEach(() => {
  rmSync(claudeDir, { recursive: true, force: true });
});

interface ToolResult {
  text: string;
  isError: boolean;
}

/** claude's record: the first message, the question, and the result it got for it, if any. */
function writeRecord(result: ToolResult | undefined): void {
  const entries: unknown[] = [
    { type: 'user', message: { role: 'user', content: FIRST_MESSAGE } },
    {
      type: 'assistant',
      message: {
        role: 'assistant',
        model: 'claude-sonnet-5',
        content: [{ type: 'tool_use', id: TOOL_USE, name: 'AskUserQuestion', input: { questions: QUESTIONS } }],
      },
    },
  ];
  if (result) {
    entries.push({
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: TOOL_USE, is_error: result.isError, content: result.text }],
      },
    });
  }
  const project = join(claudeDir, 'projects', '-tmp-demo');
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${CLAUDE_SESSION}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join('\n'));
}

/** A server holding one issue whose session asked the questions. */
function serverWith(request: { state: 'pending' | 'answered' | 'cancelled'; answer?: QuestionSubmission }): Api {
  const base = { sessionId: 'ses_1', seq: null, issueItemVersionId: null };
  const items: Item[] = [
    { ...base, id: 1, kind: 'user_message', text: FIRST_MESSAGE, delivery: 'delivered' },
    {
      ...base,
      id: 2,
      seq: 3,
      kind: 'request',
      requestId: 'req_1',
      toolName: 'AskUserQuestion',
      input: { questions: QUESTIONS },
      ...request,
    },
  ];
  const events: TimelineFixture[] = [
    fixtureStart(1, CLAUDE_SESSION),
    { kind: 'request', requestId: 'req_1', toolUseId: TOOL_USE },
  ];
  const issue = { id: 'iss_1', title: '提问', status: 'running', createdAt: '2026-09-29T10:00:00.000Z', session: { id: 'ses_1', source: 'start' } };
  const server = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async () => fixtureItems(items, events),
    sessionRecord: async () => fixtureRecord(events),
    preview: async () => FIRST_MESSAGE,
    issueItems: async () => [],
  };
  return server as unknown as Api;
}

async function check(
  request: { state: 'pending' | 'answered' | 'cancelled'; answer?: QuestionSubmission },
  result: ToolResult | undefined,
) {
  writeRecord(result);
  const report = await checkTranscripts(serverWith(request), { agent: 'claude', claudeDirs: [claudeDir] });
  return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

describe('check-transcripts：回答了的提问', () => {
  it('没写整体想法：列出提交的内容和 claude 收到的全文，全部通过', async () => {
    const report = await check({ state: 'answered', answer: ALLOWED }, { text: ALLOWED_RESULT, isError: false });

    expect(report.failed).toEqual([]);
    expect(report.failures).toBe(0);
    expect(report.text).toContain('req_1');
    expect(report.text).toContain(JSON.stringify(ALLOWED));
    // The whole text, as a JSON string: whitespace and line breaks can be told apart.
    expect(report.text).toContain(JSON.stringify(ALLOWED_RESULT));
  });

  it('写了整体想法：claude 收到的是驳回，整体想法是原文，没答的题标着没有回答', async () => {
    const report = await check({ state: 'answered', answer: DENIED }, { text: DENIED_RESULT, isError: true });

    expect(report.failed).toEqual([]);
    expect(report.text).toContain(JSON.stringify(DENIED_RESULT));
  });

  it('claude 的记录里没有这次提问的结果：不通过', async () => {
    const report = await check({ state: 'answered', answer: ALLOWED }, undefined);

    expect(report.failures).toBe(1);
    expect(report.failed[0]).toContain('claude 收到了对提问 req_1 的回答');
  });

  it('自己输入的答案到 claude 那里少了首尾空白：不通过，指出是哪一段', async () => {
    const trimmed = ALLOWED_RESULT.replace(OWN, OWN.trim());
    const report = await check({ state: 'answered', answer: ALLOWED }, { text: trimmed, isError: false });

    expect(report.failures).toBe(1);
    expect(report.failed[0]).toContain('逐字');
    expect(report.text).toContain(JSON.stringify(OWN));
  });

  it('整体想法到 claude 那里被改过：不通过', async () => {
    const changed = DENIED_RESULT.replace(COMMENT, COMMENT.trim());
    const report = await check({ state: 'answered', answer: DENIED }, { text: changed, isError: true });

    expect(report.failed.join('\n')).toContain('逐字');
  });

  it('点选的选项不在 claude 收到的内容里：不通过', async () => {
    const other = ALLOWED_RESULT.replace('单元测试, 类型检查', '单元测试');
    const report = await check({ state: 'answered', answer: ALLOWED }, { text: other, isError: false });

    expect(report.failures).toBe(1);
    expect(report.failed[0]).toContain('点选的选项');
    expect(report.text).toContain('类型检查');
  });

  it('写了整体想法，claude 收到的却不是驳回：不通过', async () => {
    const report = await check({ state: 'answered', answer: DENIED }, { text: DENIED_RESULT, isError: false });

    expect(report.failed.join('\n')).toContain('驳回');
  });

  it('没写整体想法，没答的题却出现在 claude 收到的内容里：不通过', async () => {
    const leaked = ALLOWED_RESULT.replace('. Read the answers', ', "缩进用什么？"="2 个空格". Read the answers');
    const report = await check({ state: 'answered', answer: ALLOWED }, { text: leaked, isError: false });

    expect(report.failed.join('\n')).toContain('没答的题');
  });

  it('写了整体想法，没答的题没有标明：不通过', async () => {
    const unmarked = DENIED_RESULT.replace(UNANSWERED_INDENT, '');
    const report = await check({ state: 'answered', answer: DENIED }, { text: unmarked, isError: true });

    expect(report.failed.join('\n')).toContain('没答的题');
  });

  it('带引号或 ", " 的选项，claude 收到的是加了引号的写法，也算在里面', async () => {
    const quoted: QuestionSubmission = { answers: [{ question: 1, labels: ['a, "b"', 'lint'] }] };
    const text = `Your questions have been answered: "提交前要跑哪些检查？"="${JSON.stringify('a, "b"')}, lint". You can now continue with these answers in mind.`;
    const report = await check({ state: 'answered', answer: quoted }, { text, isError: false });

    expect(report.failed).toEqual([]);
    expect(report.checks).toBeGreaterThan(4);
  });

  it('还在等待的提问、已作废的提问只列出来，不检查', async () => {
    const pending = await check({ state: 'pending' }, undefined);
    expect(pending.failed).toEqual([]);
    expect(pending.text).toContain('req_1');
    expect(pending.text).toContain('等待中');

    const cancelled = await check({ state: 'cancelled' }, { text: composeReply({ kind: 'permission_denied' }), isError: true });
    expect(cancelled.failed).toEqual([]);
    expect(cancelled.text).toContain('已作废');
    const byUser = { state: 'cancelled', closedReason: 'user' } as const;
    expect((await check(byUser, undefined)).text).toContain('提问 req_1（时间线上显示：已取消）');
  });
});

// ---- plans ----
// A plan mode issue: the first version of the plan was sent back with annotations, the second one
// executed, which started a second session. Each session has its own claude record. The versions
// are read from the issue's plan item; the requests on the timeline only point to them.

const PLANNING_CLAUDE = '0b1c2d3e-0000-4000-8000-00000000000a';
const EXECUTING_CLAUDE = '0b1c2d3e-0000-4000-8000-00000000000b';
const PLAN_1 = '# 看板\n\n- 第一步\n- 第二步\n';
const PLAN_2 = '# 看板\n\n- 第一步和第二步\n\n## 验证\n';
const TIME = '2026-09-30T10:00:00.000Z';
const REVIEW: PlanReview = {
  annotations: [
    { id: 'b', quote: '第一步\n第二步', start: 5, end: 12, comment: '合成一步。\n ', createdAt: TIME, updatedAt: TIME },
    { id: 'a', quote: '看板', start: 0, end: 2, comment: '加一节验证', createdAt: TIME, updatedAt: TIME },
  ],
  comment: '  整体可以。\n',
};
const REVISION = '  整体可以。\n\n\n> 看板\n加一节验证\n\n> 第一步\n> 第二步\n合成一步。\n ';

const PLAN_FILE = '/Users/me/.claude/plans/kanban.md';

/** A version of the plan of iss_1 as the server lists it, brought by a request of ses_plan. */
function planVersion(version: number, requestId: string, fields: Partial<IssueItemVersion>): IssueItemVersion {
  return {
    id: `iiv_${version}`,
    issueItemId: 'ii_1',
    version,
    filePath: PLAN_FILE,
    sessionId: 'ses_plan',
    requestId,
    state: 'pending',
    annotations: [],
    decision: null,
    decidedAt: null,
    executionSessionId: null,
    createdAt: TIME,
    updatedAt: TIME,
    ...fields,
  };
}

const REVISED = { state: 'revised', decision: 'revise', decidedAt: TIME, ...REVIEW } as const;

/** What the stand-in server answers about the plan of the issue: its item, and the content of each version. */
function planOf(versions: IssueItemVersion[], contents: Record<number, string>) {
  const item: IssueItem = { id: 'ii_1', issueId: 'iss_1', type: 'plan', createdAt: TIME, updatedAt: TIME, versions };
  return {
    issueItems: async () => [item],
    itemVersion: async (_issueId: string, ref: { version: number }) => ({
      ...versions.find((version) => version.version === ref.version),
      content: contents[ref.version],
    }),
  };
}

function recordAt(claudeSessionId: string, entries: unknown[]): string {
  const project = join(claudeDir, 'projects', '-tmp-demo');
  mkdirSync(project, { recursive: true });
  const path = join(project, `${claudeSessionId}.jsonl`);
  writeFileSync(path, entries.map((entry) => JSON.stringify(entry)).join('\n'));
  return path;
}

interface PlanCase {
  /** What claude received for the first version. */
  revision?: { text: string; isError: boolean };
  /** The first message of the executing session, given the path of the planning record. */
  executionMessage?: (planningRecord: string) => string;
  permissionMode?: string;
  /** Changes to the two versions as the server lists them. */
  versions?: (versions: [IssueItemVersion, IssueItemVersion]) => IssueItemVersion[];
  /** The full text the server kept of each version, by number. */
  contents?: Record<number, string>;
  /** Which version the second request on the timeline points to. */
  secondPointsTo?: string | null;
}

async function checkPlans(options: PlanCase = {}) {
  const planningEntries: unknown[] = [
    { type: 'user', message: { role: 'user', content: FIRST_MESSAGE }, permissionMode: 'plan' },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_p1', name: 'ExitPlanMode' }] } },
  ];
  const revision = options.revision ?? { text: REVISION, isError: true };
  planningEntries.push({
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_p1', is_error: revision.isError, content: revision.text }] },
  });
  const planningRecord = recordAt(PLANNING_CLAUDE, planningEntries);
  const message = (options.executionMessage ?? ((path) => executionPrompt(PLAN_2, path)))(planningRecord);
  recordAt(EXECUTING_CLAUDE, [
    { type: 'user', message: { role: 'user', content: message }, permissionMode: options.permissionMode ?? 'bypassPermissions' },
  ]);

  const base = { seq: null, issueItemVersionId: null };
  const planning: Item[] = [
    { ...base, sessionId: 'ses_plan', id: 1, kind: 'user_message', text: FIRST_MESSAGE, delivery: 'delivered' },
    {
      ...base,
      sessionId: 'ses_plan',
      id: 2,
      kind: 'request',
      requestId: 'req_p1',
      toolName: 'ExitPlanMode',
      state: 'answered',
      input: { plan: PLAN_1, planFilePath: PLAN_FILE },
      issueItemVersionId: 'iiv_1',
    },
    {
      ...base,
      sessionId: 'ses_plan',
      id: 3,
      kind: 'request',
      requestId: 'req_p2',
      toolName: 'ExitPlanMode',
      state: 'answered',
      input: { plan: PLAN_2, planFilePath: PLAN_FILE },
      issueItemVersionId: options.secondPointsTo === undefined ? 'iiv_2' : options.secondPointsTo,
    },
  ];
  const versions: [IssueItemVersion, IssueItemVersion] = [
    planVersion(1, 'req_p1', REVISED),
    planVersion(2, 'req_p2', { state: 'executed', decision: 'execute', decidedAt: TIME, executionSessionId: 'ses_exec' }),
  ];
  const executing: Item[] = [
    { ...base, sessionId: 'ses_exec', id: 4, kind: 'user_message', text: message, delivery: 'delivered' },
  ];
  const events: Record<string, TimelineFixture[]> = {
    ses_plan: [
      fixtureStart(1, PLANNING_CLAUDE),
      { kind: 'request', requestId: 'req_p1', toolUseId: 'toolu_p1' },
      { kind: 'request', requestId: 'req_p2', toolUseId: 'toolu_p2' },
    ],
    ses_exec: [fixtureStart(1, EXECUTING_CLAUDE)],
  };
  const sessions = [
    { id: 'ses_plan', previousSessionId: null, source: 'start', status: 'ended' },
    { id: 'ses_exec', previousSessionId: 'ses_plan', source: 'execute', status: 'running' },
  ];
  const issue = { id: 'iss_1', title: '看板', status: 'running', createdAt: TIME, session: sessions[1], sessions };
  const server = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async (sessionId: string) => fixtureItems((sessionId === 'ses_plan' ? planning : executing), events[sessionId]),
    sessionRecord: async (sessionId: string) => fixtureRecord(events[sessionId]),
    preview: async () => FIRST_MESSAGE,
    prompts: async () => defaultPrompts(),
    ...planOf(options.versions ? options.versions(versions) : versions, options.contents ?? { 1: PLAN_1, 2: PLAN_2 }),
  };
  const report = await checkTranscripts(server as unknown as Api, { agent: 'claude', claudeDirs: [claudeDir] });
  return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')), planningRecord };
}

describe('check-transcripts：审阅和执行 plan', () => {
  it('两条会话都检查：发回的批注与模板逐字相同；执行会话收到的第一条消息是 plan 全文加规划会话的记录，以最大权限', async () => {
    const report = await checkPlans();

    expect(report.failed).toEqual([]);
    expect(report.text).toContain('会话 ses_plan');
    expect(report.text).toContain('会话 ses_exec：执行 ses_plan 的 plan（V2，req_p2）');
    expect(report.text).toContain(JSON.stringify(REVISION));
    expect(report.text).toContain('已执行，执行会话是 ses_exec');
    expect(report.text).toContain('以最大权限执行 plan');
  });

  it('列出这个 Issue 的 plan 有哪几版、各是什么状态；每一版写明版本号和它的请求', async () => {
    const report = await checkPlans();

    expect(report.text).toContain('plan 的版本：V1 已发回、V2 已执行');
    expect(report.text).toContain('plan V1（req_p1，已发回）');
    expect(report.text).toContain('plan V2（req_p2，已执行）');
    expect(report.text).toContain('claude 收到了对 plan V1 的批注');
  });

  it('每一版存下的全文都与 claude 提交的（请求的 input.plan）对过', async () => {
    const report = await checkPlans();

    expect(report.text).toContain('OK   plan V1：存下的全文与 claude 提交的逐字相同');
    expect(report.text).toContain('OK   plan V2：存下的全文与 claude 提交的逐字相同');
  });

  it('某一版存下的全文与 claude 提交的不同（例如少了末尾的换行）：不通过；执行会话的第一条消息按存下的全文核对，也不通过', async () => {
    const report = await checkPlans({ contents: { 1: PLAN_1, 2: PLAN_2.trimEnd() } });

    expect(report.failed.join('\n')).toContain('plan V2：存下的全文与 claude 提交的逐字相同');
    expect(report.failed.join('\n')).toContain('终端执行 plan 时的第一条消息');
    expect(report.failed.join('\n')).not.toContain('plan V1');
  });

  it('没有哪一版的 executionSessionId 指向执行会话：不通过', async () => {
    const report = await checkPlans({
      versions: ([first, second]) => [first, { ...second, executionSessionId: null }],
    });

    expect(report.failed.join('\n')).toContain('会话 ses_exec 执行的那一版 plan 在 Issue 的 plan 里');
    expect(report.text).toContain('没找到是哪一版');
  });

  it('时间线上的请求指向的版本不在 Issue 的 plan 里：不通过', async () => {
    const report = await checkPlans({ secondPointsTo: 'iiv_gone' });

    expect(report.failed.join('\n')).toContain('请求 req_p2 指向的版本 iiv_gone 在 Issue 的 plan 里');
  });

  it('读不出 plan 的请求（不指向任何版本）只列出来', async () => {
    const report = await checkPlans({ secondPointsTo: null });

    expect(report.text).toContain('req_p2');
    expect(report.text).toContain('读不出 plan，没有版本');
    expect(report.failed.join('\n')).not.toContain('req_p2');
  });

  it('等你审阅、已作废、内容没保存下来的版本只列出来，不核对批注', async () => {
    for (const [state, label] of [
      ['pending', '等你审阅'],
      ['cancelled', '已作废'],
      ['closed', '已回答，内容没有保存下来'],
    ] as const) {
      const report = await checkPlans({
        versions: ([first, second]) => [{ ...first, state, decision: null, decidedAt: null }, second],
      });

      expect(report.text).toContain(`plan V1（req_p1，${label}）`);
      expect(report.failed).toEqual([]);
      expect(report.text).not.toContain('claude 收到了对 plan V1 的批注');
    }
  });

  it('驳回理由被改过（例如评论的首尾空白没了）：不通过，列出模板和 claude 收到的', async () => {
    const report = await checkPlans({ revision: { text: REVISION.replace('合成一步。\n ', '合成一步。'), isError: true } });

    expect(report.failed).toHaveLength(1);
    expect(report.failed[0]).toContain('逐字相同');
    expect(report.text).toContain(`模板：${JSON.stringify(REVISION)}`);
  });

  it('批注到 claude 那里不是驳回：不通过', async () => {
    const report = await checkPlans({ revision: { text: REVISION, isError: false } });

    expect(report.failed.join('\n')).toContain('驳回');
  });

  it('执行会话的第一条消息少了指向规划会话记录的那句：不通过', async () => {
    const report = await checkPlans({ executionMessage: () => executionPrompt(PLAN_2, undefined) });

    expect(report.failed.join('\n')).toContain('终端执行 plan 时的第一条消息');
  });

  it('交这一版的会话已删除：执行会话的第一条消息只有 plan 全文，没有指向记录的那句，通过', async () => {
    const gone = ([first, second]: [IssueItemVersion, IssueItemVersion]) => [
      first,
      { ...second, sessionId: null, requestId: null },
    ];
    const report = await checkPlans({ versions: gone, executionMessage: () => executionPrompt(PLAN_2, undefined) });
    expect(report.failed).toEqual([]);

    const pointed = await checkPlans({ versions: gone });
    expect(pointed.failed.join('\n')).toContain('收到的第一条消息与终端执行 plan 时的第一条消息');
  });

  it('执行会话不是最大权限：不通过', async () => {
    const report = await checkPlans({ permissionMode: 'default' });

    expect(report.failed).toHaveLength(1);
    expect(report.failed[0]).toContain('最大权限');
  });
});

// ---- requests left by a restart of the dispatcher ----
// claude was waiting when its dispatcher restarted. The request kept waiting (detached), and the
// answer went to the resumed claude as a message of the server's making, not as a tool result.

describe('check-transcripts：Dispatcher 重启后才回答的提问和 plan（detached）', () => {
  const SUBMISSION: QuestionSubmission = {
    answers: [
      { question: 0, labels: [], custom: OWN },
      { question: 1, labels: ['lint'] },
    ],
    comment: COMMENT,
  };
  /** The server's sentence, the comment and every question with its answer, in the package's format. */
  const ANSWER_MESSAGE = composeReply({ kind: 'answers', agent: 'claude', detached: true, questions: listedQuestions(QUESTIONS), answers: givenAnswers(SUBMISSION) });
  const INTERRUPTED = '[Tool call interrupted: the session ended before this call\'s result was recorded, so its outcome is unknown.]';

  /** The question was detached, the session resumed, and the answer sent as `shown`; claude's record holds `received`. */
  async function checkQuestion(shown: string, received: string | null = shown) {
    const entries: unknown[] = [
      { type: 'user', message: { role: 'user', content: FIRST_MESSAGE } },
      {
        type: 'assistant',
        message: { role: 'assistant', content: [{ type: 'tool_use', id: TOOL_USE, name: 'AskUserQuestion', input: { questions: QUESTIONS } }] },
      },
      // What Claude Code writes for the call when the session is resumed.
      { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: TOOL_USE, content: INTERRUPTED }] } },
    ];
    if (received !== null) entries.push({ type: 'user', message: { role: 'user', content: received } });
    recordAt(CLAUDE_SESSION, entries);

    const base = { sessionId: 'ses_1', seq: null, issueItemVersionId: null };
    const items: Item[] = [
      { ...base, id: 1, kind: 'user_message', text: FIRST_MESSAGE, delivery: 'delivered' },
      {
        ...base,
        id: 2,
        kind: 'request',
        requestId: 'req_1',
        toolName: 'AskUserQuestion',
        input: { questions: QUESTIONS },
        state: 'answered',
        detached: true,
        answer: SUBMISSION,
      },
      { ...base, id: 3, kind: 'session_interrupted' },
      { ...base, id: 4, seq: 6, kind: 'session_started', resumed: true },
      { ...base, id: 5, kind: 'user_message', text: shown, delivery: 'delivered', origin: 'question_answer' },
    ];
    const events: TimelineFixture[] = [
      fixtureStart(1, CLAUDE_SESSION),
      { kind: 'request', requestId: 'req_1', toolUseId: TOOL_USE },
      fixtureStart(6, CLAUDE_SESSION),
    ];
    const issue = { id: 'iss_1', title: '提问', status: 'running', createdAt: TIME, session: { id: 'ses_1', source: 'start' } };
    const server = {
      projects: async () => [{ id: 'prj_1' }],
      issuesOf: async () => [issue],
      items: async () => fixtureItems(items, events),
      sessionRecord: async () => fixtureRecord(events),
      preview: async () => FIRST_MESSAGE,
      issueItems: async () => [],
    };
    const report = await checkTranscripts(server as unknown as Api, { agent: 'claude', claudeDirs: [claudeDir] });
    return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
  }

  it('提问：回答作为一条消息到了 claude，开头是 Server 的说明，用户写的原样，没答的题标着没有回答', async () => {
    const report = await checkQuestion(ANSWER_MESSAGE);

    expect(report.failed).toEqual([]);
    expect(report.text).toContain('claude 已不在等这次提问');
    expect(report.text).toContain(JSON.stringify(ANSWER_MESSAGE));
    // The result Claude Code wrote for the interrupted call is listed, not taken for the answer.
    expect(report.text).toContain('Tool call interrupted');
  });

  it('提问：claude 的记录里没有这条消息：不通过', async () => {
    const report = await checkQuestion(ANSWER_MESSAGE, null);

    expect(report.failed.join('\n')).toContain('claude 收到了对提问 req_1 的回答（作为一条消息）');
  });

  it('提问：自己输入的答案被改过：不通过', async () => {
    const trimmed = ANSWER_MESSAGE.replace(OWN, OWN.trim());
    const report = await checkQuestion(trimmed);

    expect(report.failed.join('\n')).toContain('逐字');
  });

  it('提问：消息开头不是 Server 的那句说明，或者没答的题没有标明：不通过', async () => {
    const intro = ANSWER_MESSAGE.split('\n')[0]!;
    const noIntro = await checkQuestion(ANSWER_MESSAGE.replace(intro, 'Here you go.'));
    expect(noIntro.failed.join('\n')).toContain('与入口拼出的逐字相同');

    const unmarked = await checkQuestion(ANSWER_MESSAGE.replace(UNANSWERED_INDENT, ''));
    expect(unmarked.failed.join('\n')).toContain('没答的题');
  });

  /**
   * The first version of the plan was detached and sent back as `shown`; claude's record holds `received`.
   * `reporter`: the Reporter handed the version in, no call waited for it.
   */
  async function checkPlan(shown: string, received: string | null = shown, reporter = false) {
    const entries: unknown[] = [
      { type: 'user', message: { role: 'user', content: FIRST_MESSAGE }, permissionMode: 'plan' },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_p1', name: 'ExitPlanMode' }] } },
    ];
    if (received !== null) entries.push({ type: 'user', message: { role: 'user', content: received }, permissionMode: 'plan' });
    recordAt(PLANNING_CLAUDE, entries);

    const base = { sessionId: 'ses_plan', seq: null, issueItemVersionId: null };
    const items: Item[] = [
      { ...base, id: 1, kind: 'user_message', text: FIRST_MESSAGE, delivery: 'delivered' },
      {
        ...base,
        id: 2,
        kind: 'request',
        requestId: 'req_p1',
        toolName: 'ExitPlanMode',
        state: 'answered',
        ...(reporter
          ? { request: { kind: 'plan', native: false, plan: { plan: PLAN_1 }, via: 'reporter' } }
          : { detached: true }),
        input: reporter ? {} : { plan: PLAN_1, planFilePath: PLAN_FILE },
        issueItemVersionId: 'iiv_1',
      } as Item,
      { ...base, id: 3, kind: 'session_interrupted' },
      { ...base, id: 4, kind: 'user_message', text: shown, delivery: 'delivered', origin: 'plan_review' },
    ];
    const events: TimelineFixture[] = [
      fixtureStart(1, PLANNING_CLAUDE),
      { kind: 'request', requestId: 'req_p1', toolUseId: 'toolu_p1' },
    ];
    const issue = { id: 'iss_1', title: '看板', status: 'running', createdAt: TIME, session: { id: 'ses_plan', source: 'start' } };
    const server = {
      projects: async () => [{ id: 'prj_1' }],
      issuesOf: async () => [issue],
      items: async () => fixtureItems(items, events),
      sessionRecord: async () => fixtureRecord(events),
      preview: async () => FIRST_MESSAGE,
      ...planOf([planVersion(1, 'req_p1', REVISED)], { 1: PLAN_1 }),
    };
    const report = await checkTranscripts(server as unknown as Api, { agent: 'claude', claudeDirs: [claudeDir] });
    return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
  }

  /** What the package sends for REVIEW once claude no longer waits for the plan: its sentence, a blank line, the rejection's content. */
  const DETACHED_REVISION = composeReply({ kind: 'revision', agent: 'claude', native: true, detached: true, review: REVIEW });

  it('plan：批注作为一条消息到了 claude，全文是 Server 的说明、空行，然后与驳回理由相同的内容', async () => {
    const report = await checkPlan(DETACHED_REVISION);

    expect(report.failed).toEqual([]);
    expect(report.text).toContain('claude 已不在等这一版 plan');
    expect(DETACHED_REVISION.endsWith(`\n\n${REVISION}`)).toBe(true);
  });

  it('plan：消息与模板不同（例如评论的首尾空白没了）、或者 claude 的记录里没有：不通过', async () => {
    const changed = await checkPlan(DETACHED_REVISION.trimEnd());
    expect(changed.failed.join('\n')).toContain('与模板逐字相同');

    const missing = await checkPlan(DETACHED_REVISION, null);
    expect(missing.failed.join('\n')).toContain('claude 收到了对 plan V1 的批注（作为一条消息）');
  });

  it('Reporter 交上的 plan：批注作为一条消息到了 claude，全文与驳回理由相同，没有 Server 的说明', async () => {
    const report = await checkPlan(REVISION, REVISION, true);
    expect(report.failed).toEqual([]);
    expect(report.text).toContain('这一版由 Reporter 交上');

    const changed = await checkPlan(REVISION.trimEnd(), REVISION.trimEnd(), true);
    expect(changed.failed.join('\n')).toContain('与模板逐字相同');
  });
});

it('checks v4 native handles and string question IDs from the HTTP timeline', async () => {
  writeRecord({ text: DENIED_RESULT, isError: true });
  const api = serverWith({ state: 'answered', answer: { ...DENIED, answers: DENIED.answers.map(answer => ({ ...answer, question: String(answer.question) })) } });
  expect((await checkTranscripts(api, { agent: 'claude', claudeDirs: [claudeDir] })).failures).toBe(0);
});
