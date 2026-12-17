import { fixtureItems, fixtureRecord, fixtureStart, type TimelineFixture } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import { codexUserTexts } from '../src/codex.ts';
import { readCodexTranscript } from '../src/codex-transcript.ts';
import { type AskedQuestion, type GivenAnswer, CATALOG, composeLaunch, composeReply } from '@vibench/prompts';
import { executionPrompt } from '../src/plan-review.ts';
import type { Item, Issue, IssueItemVersion, Session } from '../src/types.ts';
import { defaultPrompts } from './support/prompts.ts';

// Minimal shapes measured in P7's Codex 0.162.1 rollouts; no account, path or prompt data copied.
const THREAD = '00000000-0000-4000-8000-000000000001';
const FIRST = '  First message\n';
const OWN = '  HELLO, "world"\n';
/** The question of question() as the package lists it with its answer. */
const GREETING: AskedQuestion = { id: 'greeting', question: 'What greeting?', labels: ['HELLO', 'HI'], multiSelect: false };
/** What Codex gets for an answer to GREETING after a restart: the server's sentence, then the answer in the package's format. */
function detachedAnswer(answer: Omit<GivenAnswer, 'question'>): string {
  return composeReply({ kind: 'answers', agent: 'codex', detached: true, questions: [GREETING], answers: { answers: [{ question: GREETING.id, ...answer }] } });
}
const CONTINUE_PROMPT = composeReply({ kind: 'continue' });
let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'vibench-agent-transcripts-'));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});
function nativeUser(text: string, kinds: string[] = ['user.text']) {
  return {
    type: 'response_item',
    payload: {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text }],
      internal_chat_message_metadata_passthrough: { content_item_kinds: kinds },
    },
  };
}
function record(rows: unknown[], id = THREAD) {
  const path = join(home, 'sessions/2026/10/13', `rollout-2026-10-13T00-00-00-${id}.jsonl`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, rows.map((row) => JSON.stringify(row)).join('\n'));
  return path;
}
function meta(id = THREAD) {
  return { type: 'session_meta', payload: { id } };
}

it.each([
  ['default', 'first', 'never', 'danger-full-access', true],
  ['plan', 'first', 'never', 'danger-full-access', false],
  ['default', 'second', 'never', 'danger-full-access', false],
  ['default', 'first', 'on-request', 'danger-full-access', false],
  ['default', 'first', 'never', 'workspace-write', false],
] as const)(
  'Codex reads execution permissions with collaboration mode %s for turn %s (%s, %s)',
  (mode, turn, approval, sandbox, expected) => {
    const path = record([
      meta(),
      { type: 'event_msg', payload: { type: 'task_started', turn_id: turn, collaboration_mode_kind: mode } },
      {
        type: 'turn_context',
        payload: { turn_id: 'first', approval_policy: approval, sandbox_policy: { type: sandbox } },
      },
      nativeUser(FIRST),
    ]);
    expect(readCodexTranscript(path).executionMode).toBe(expected);
  },
);
function message(id: number, text: string, fields: Partial<Item> = {}): Item {
  return {
    id,
    seq: null,
    sessionId: 's1',
    issueItemVersionId: null,
    kind: 'user_message',
    text,
    delivery: 'delivered',
    ...fields,
  } as Item;
}
function fixture() {
  const sessions = [{ id: 's1', agent: 'codex', previousSessionId: null, source: 'start', agentSessionId: THREAD }] as Session[];
  const items: Record<string, Item[]> = { s1: [message(1, FIRST)] };
  const events: Record<string, TimelineFixture[]> = {
    s1: [
      fixtureStart(1, THREAD),
    ],
  };
  const versions: IssueItemVersion[] = [];
  const issue = { id: 'i1', number: 7, title: 'mixed', agent: 'claude', createdAt: '', status: 'running', sessions } as Issue;
  const prompts = defaultPrompts();
  const api = {
    prompts: async () => prompts,
    projects: async () => [{ id: 'p1' }],
    issuesOf: async () => [issue],
    items: async (id: string) => fixtureItems(items[id], events[id]),
    sessionRecord: async (id: string) => fixtureRecord(events[id]),
    preview: async () => FIRST,
    issueItems: async () => [{ type: 'plan', versions }],
    itemVersion: async () => ({ content: '# Plan\n' }),
  } as unknown as Api;
  const rows: unknown[] = [
    meta(),
    nativeUser('<environment_context>ignored</environment_context>', ['environments.environment_context']),
    nativeUser(FIRST),
  ];
  const options = { agent: 'codex' as 'codex' | 'claude', codexHome: home, claudeDirs: [home] };
  return { api, sessions, items, events, versions, prompts, rows, options };
}
async function run(f = fixture(), extra: { expected?: string; title?: string } = {}) {
  record(f.rows);
  const report = await checkTranscripts(f.api, { ...f.options, ...extra });
  return { ...report, text: report.lines.join('\n') };
}
function question(f: ReturnType<typeof fixture>) {
  const q: Item = {
    id: 2,
    seq: 2,
    sessionId: 's1',
    issueItemVersionId: null,
    kind: 'request',
    requestId: 'q1',
    toolName: 'item/tool/requestUserInput',
    input: { itemId: 'call_q1' },
    request: {
      kind: 'question',
      native: true,
      questions: [{ id: 'greeting', question: 'What greeting?', options: [{ label: 'HELLO' }, { label: 'HI' }] }],
    },
    state: 'answered',
    answer: { answers: [{ question: 'greeting', labels: [], custom: OWN }] },
  };
  f.items.s1!.push(q);
  f.events.s1!.push({ kind: 'request', requestId: 'q1', toolUseId: 'call_q1' });
  return q;
}
it.each(
  [[], ['--agent', 'all'], ['--agent', ''], ['--agent'], ['--agent', '--issue', 'mixed']].map((args) => ({ args })),
)('CLI rejects invalid Agent selection before looking for a stack: %j', ({ args }) => {
  const result = spawnSync(
    process.execPath,
    [resolve(import.meta.dirname, '../scripts/stack.ts'), 'check-transcripts', ...args],
    { encoding: 'utf8', env: { ...process.env, VIBENCH_STACK_STATE: join(home, 'absent.json') } },
  );
  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain('claude');
  expect(result.stderr).toContain('codex');
});
it('Codex reads only native user.text, preserves whitespace and compares the first input', async () => {
  const f = fixture();
  const path = record(f.rows);
  expect(codexUserTexts(path)).toEqual([FIRST]);
  expect((await run(f)).failures).toBe(0);
  expect((await run(f, { expected: FIRST.trim() })).text).toMatch(/FAIL.*第一条消息/);
});
it('Codex excludes repository instructions grouped with environment context from user input', async () => {
  const f = fixture();
  f.rows.splice(
    1,
    1,
    nativeUser('# AGENTS.md\n<environment_context>test</environment_context>', [
      'agents_md.instructions',
      'environments.environment_context',
    ]),
  );
  expect(codexUserTexts(record(f.rows))).toEqual([FIRST]);
  expect((await run(f)).failures).toBe(0);
});
it('Codex rejects actual user text mixed with repository instructions rather than silently dropping it', () => {
  const path = record([meta(), nativeUser(FIRST, ['agents_md.instructions', 'user.text'])]);
  expect(() => codexUserTexts(path)).toThrow();
});
// Codex 0.163.0 exec/wait result recorded in Q's walkthrough (ses_01M5GJPX1AQX3WQYJ2XPSS2ZC6), copied as-is.
const BLOCKS_CALL = 'call_056f73a072fe4aff9035daeb2be563ea';
const BLOCKS = [
  { type: 'input_text', text: 'Script completed\nWall time 0.0 seconds\nOutput:\n' },
  {
    type: 'input_text',
    text: '{"chunk_id":"0c6ef5","wall_time_seconds":19.878179042,"exit_code":0,"original_token_count":4,"output":"STEER_TOOL_OK\\n"}',
  },
];
function toolOutput(output: unknown, callId: unknown = BLOCKS_CALL) {
  return { type: 'response_item', payload: { type: 'function_call_output', call_id: callId, output } };
}
it('Codex tool output given as text blocks is read as their text in order', async () => {
  const f = fixture();
  f.rows.push(
    toolOutput('Script running with cell ID 1\nWall time 1.0 seconds\nOutput:\n', 'call_string'),
    toolOutput(BLOCKS),
  );
  expect(readCodexTranscript(record(f.rows)).results).toEqual([
    {
      toolUseId: 'call_string',
      text: 'Script running with cell ID 1\nWall time 1.0 seconds\nOutput:\n',
      isError: false,
    },
    { toolUseId: BLOCKS_CALL, text: BLOCKS[0]!.text + BLOCKS[1]!.text, isError: false },
  ]);
  expect((await run(f)).failures).toBe(0);
});
it.each([
  ['empty block list', []],
  ['image block', [BLOCKS[0], { type: 'input_image', image_url: 'data:image/png;base64,AA==' }]],
  ['text block without text', [{ type: 'input_text' }]],
  ['text block with non-string text', [{ type: 'input_text', text: 1 }]],
  ['object', { text: 'x' }],
  ['missing', undefined],
])('unrecognizable Codex tool output still fails: %s', async (_, output) => {
  const f = fixture();
  f.rows.push(toolOutput(output));
  expect(() => readCodexTranscript(record(f.rows))).toThrow('function_call_output');
  expect((await run(f)).failures).toBeGreaterThan(0);
});
it('text-block tool output without a call ID fails', () => {
  expect(() => readCodexTranscript(record([meta(), nativeUser(FIRST), toolOutput(BLOCKS, null)]))).toThrow(
    'function_call_output',
  );
});
it.each(['missing metadata', 'unknown kind', 'only environment', 'bad JSON', 'wrong thread', 'empty'])(
  'unrecognizable native record fails: %s',
  async (kind) => {
    const f = fixture();
    if (kind === 'missing metadata')
      f.rows.push({
        type: 'response_item',
        payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'unclassified' }] },
      });
    if (kind === 'unknown kind') f.rows.push(nativeUser('unclassified', ['future.input']));
    if (kind === 'only environment') f.rows.splice(2);
    if (kind === 'wrong thread') f.rows[0] = meta('other');
    if (kind === 'empty') f.rows.length = 0;
    if (kind === 'bad JSON') {
      const path = record([]);
      writeFileSync(path, '{broken');
      const report = await checkTranscripts(f.api, f.options);
      expect(report.failures).toBeGreaterThan(0);
      return;
    }
    expect((await run(f)).failures).toBeGreaterThan(0);
  },
);
it('no matching sessions fails for all issues, a selected issue, or drafts only', async () => {
  const f = fixture();
  f.sessions[0]!.agent = 'claude';
  expect((await run(f)).text).toMatch(/FAIL.*没有.*codex.*会话/);
  expect((await run(f, { title: 'mixed' })).failures).toBeGreaterThan(0);
  f.sessions.length = 0;
  expect((await run(f)).failures).toBeGreaterThan(0);
});
it('an entirely empty scope reports no selected Agent sessions', async () => {
  const f = fixture();
  f.api.projects = async () => [];
  expect((await run(f)).text).toMatch(/FAIL.*没有.*codex.*会话/);
});
it('missing starts cannot pass an empty check', async () => {
  const f = fixture();
  f.events.s1 = [];
  f.items.s1 = [];
  expect((await run(f)).failures).toBeGreaterThan(0);
});
it('delivered duplicates, failed messages and automatic Continue are checked against native inputs', async () => {
  const f = fixture();
  f.items.s1!.push(
    message(2, CONTINUE_PROMPT, { origin: 'auto_resume' }),
    message(3, OWN),
    message(4, OWN),
    message(5, 'failed', { delivery: 'failed' }),
  );
  f.rows.push(nativeUser(CONTINUE_PROMPT), nativeUser(OWN), nativeUser(OWN));
  expect((await run(f)).failures).toBe(0);
  f.rows.pop();
  expect((await run(f)).failures).toBeGreaterThan(0);
  f.rows.push(nativeUser(OWN), nativeUser('failed'));
  expect((await run(f)).text).toMatch(/FAIL.*未送达/);
});
it('pending and unknown delivery are reported as unresolved, never certified as delivered or absent', async () => {
  const f = fixture();
  f.items.s1!.push(message(2, OWN, { delivery: 'unknown' }), message(3, 'pending', { delivery: 'pending' }));
  expect((await run(f)).text).toMatch(/FAIL.*送达.*未确定/);
});
it('resume keeps the same thread; a changed thread marked resumed fails', async () => {
  const f = fixture();
  f.items.s1!.push({
    id: 3,
    seq: 3,
    sessionId: 's1',
    issueItemVersionId: null,
    kind: 'session_started',
    resumed: true,
  });
  f.events.s1!.push(fixtureStart(3, THREAD));
  expect((await run(f)).failures).toBe(0);
  f.events.s1![1] = fixtureStart(3, 'other');
  record([meta('other'), nativeUser(FIRST)], 'other');
  expect((await run(f)).text).toMatch(/FAIL.*恢复.*同一/);
});
it('native question JSON is matched by call ID and question ID, with exact decoded whitespace', async () => {
  const f = fixture();
  question(f);
  const output = {
    type: 'response_item',
    payload: {
      type: 'function_call_output',
      call_id: 'call_q1',
      output: JSON.stringify({ answers: { greeting: { answers: [OWN] } } }),
    },
  };
  f.rows.push(output);
  expect((await run(f)).failures).toBe(0);
  output.payload.output = JSON.stringify({ answers: { greeting: { answers: [OWN.trim()] } } });
  expect((await run(f)).text).toMatch(/FAIL.*回答/);
  output.payload.call_id = 'wrong';
  expect((await run(f)).failures).toBeGreaterThan(0);
});
it('successive native questions with the same question ID use their own tool call results', async () => {
  const f = fixture();
  const first = question(f);
  f.items.s1!.push({
    ...first,
    id: 3,
    seq: 3,
    requestId: 'q2',
    answer: { answers: [{ question: 'greeting', labels: ['HI'] }] },
  });
  f.events.s1!.push({ kind: 'request', requestId: 'q2', toolUseId: 'call_q2' });
  const output = (id: string, answer: string) => ({
    type: 'response_item',
    payload: {
      type: 'function_call_output',
      call_id: id,
      output: JSON.stringify({ answers: { greeting: { answers: [answer] } } }),
    },
  });
  f.rows.push(output('call_q2', 'HI'), output('call_q1', OWN));
  expect((await run(f)).failures).toBe(0);
  f.rows[f.rows.length - 2] = output('call_q1', 'HI');
  expect((await run(f)).failures).toBeGreaterThan(0);
});
it.each([false, true])('question message template is checked in full (detached=%s)', async (detached) => {
  const f = fixture();
  const q = question(f);
  q.detached = true;
  q.answer!.comment = '  Comment\n';
  const answers = { answers: [{ question: GREETING.id, labels: [], custom: OWN }], comment: '  Comment\n' };
  const text = detached
    ? composeReply({ kind: 'answers', agent: 'codex', detached: true, questions: [GREETING], answers })
    : composeReply({ kind: 'answers', agent: 'codex', detached: false, questions: [GREETING], answers });
  f.items.s1!.push(message(3, text, { origin: 'question_answer' }));
  f.rows.push(nativeUser(text));
  expect((await run(f)).failures).toBe(0);
  f.items.s1![2] = message(3, text + 'unexpected', { origin: 'question_answer' });
  f.rows[f.rows.length - 1] = nativeUser(text + 'unexpected');
  expect((await run(f)).text).toMatch(/FAIL.*模板逐字相同/);
});
it.each([false, true])('Codex plan revision is a message even after restart (detached=%s)', async (detached) => {
  const f = fixture();
  f.items.s1!.push({
    id: 2,
    seq: 2,
    sessionId: 's1',
    issueItemVersionId: 'v1',
    kind: 'request',
    requestId: 'p1',
    toolName: 'plan',
    request: { kind: 'plan', native: false, plan: { plan: '# Plan\n' } },
    input: {},
    state: 'answered',
    detached,
  });
  f.versions.push({
    id: 'v1',
    version: 1,
    requestId: 'p1',
    sessionId: 's1',
    state: 'revised',
    annotations: [],
    comment: OWN,
  } as unknown as IssueItemVersion);
  f.items.s1!.push(message(3, OWN, { origin: 'plan_review' }));
  f.rows.push(nativeUser(OWN));
  expect((await run(f)).failures).toBe(0);
  f.items.s1![2] = message(3, OWN.trim(), { origin: 'plan_review' });
  f.rows[f.rows.length - 1] = nativeUser(OWN.trim());
  expect((await run(f)).text).toMatch(/FAIL.*模板逐字相同/);
});
it('synthetic Codex plans use the unified request body, not native input', async () => {
  const f = fixture();
  f.items.s1!.push({
    id: 2,
    seq: 2,
    sessionId: 's1',
    issueItemVersionId: 'v1',
    kind: 'request',
    requestId: 'p1',
    toolName: 'Plan',
    request: { kind: 'plan', native: false, plan: { plan: '# Plan\n' } },
    input: {},
    state: 'pending',
  } as Item);
  f.versions.push({ id: 'v1', version: 1, sessionId: 's1', state: 'pending' } as IssueItemVersion);
  expect((await run(f)).failures).toBe(0);
  (f.items.s1![1] as any).request.plan.plan = '# Wrong\n';
  expect((await run(f)).text).toMatch(/FAIL.*全文/);
});
it('question messages select the delivered retry, preserving failed attempts as undelivered', async () => {
  const f = fixture();
  const q = question(f);
  q.detached = true;
  const text = detachedAnswer({ labels: [], custom: OWN });
  f.items.s1!.push(
    message(3, 'failed attempt', { origin: 'question_answer', delivery: 'failed' }),
    message(4, text, { origin: 'question_answer' }),
  );
  f.rows.push(nativeUser(text));
  expect((await run(f)).failures).toBe(0);
});
it('another question answer cannot stand in for a missing earlier answer', async () => {
  const f = fixture();
  const first = question(f);
  first.detached = true;
  const second = { ...first, id: 3, requestId: 'q2' };
  f.items.s1!.push(second);
  const text = detachedAnswer({ labels: [], custom: OWN });
  f.items.s1!.push(message(4, text, { origin: 'question_answer' }));
  f.rows.push(nativeUser(text));
  expect((await run(f)).text).toMatch(/FAIL.*提问 q1/);
});
it('explicit question association supports interleaved answers without borrowing another request', async () => {
  const f = fixture();
  const first = question(f);
  first.detached = true;
  const second = { ...first, id: 3, requestId: 'q2', answer: { answers: [{ question: 'greeting', labels: ['HI'] }] } };
  f.items.s1!.push(second);
  const [hi, own] = [detachedAnswer({ labels: ['HI'] }), detachedAnswer({ labels: [], custom: OWN })];
  f.items.s1!.push(
    message(4, hi, { origin: 'question_answer', answerRequestId: 'q2' } as Partial<Item>),
    message(5, own, { origin: 'question_answer', answerRequestId: 'q1' } as Partial<Item>),
  );
  f.rows.push(nativeUser(hi), nativeUser(own));
  expect((await run(f)).failures).toBe(0);
  f.items.s1!.pop();
  f.rows.pop();
  expect((await run(f)).text).toMatch(/FAIL.*提问 q1/);
});
it.each(['claude', 'codex'] as const)('cross-Agent execution checks selected sessions only: %s', async (agent) => {
  const f = fixture();
  const other = agent === 'claude' ? 'codex' : 'claude';
  f.options.agent = agent;
  f.sessions[0]!.agent = other;
  f.sessions.push({ id: 's2', agent, previousSessionId: 's1', source: 'execute' } as Session);
  // Source is intentionally not readable: skipping it must still retain the reported path for the execution prompt.
  const source = '/source/native-planning.jsonl';
  f.events.s1![0] = fixtureStart(1, THREAD, '/source/old-record.jsonl');
  f.events.s1!.push(fixtureStart(2, THREAD, source));
  const expected = executionPrompt('# Plan\n', source);
  f.events.s2 = [
    fixtureStart(1, THREAD),
  ];
  f.items.s2 = [message(1, expected)];
  f.versions.push({
    id: 'v1',
    version: 1,
    sessionId: 's1',
    state: 'executed',
    decision: 'execute',
    executionSessionId: 's2',
  } as IssueItemVersion);
  const context = {
    type: 'turn_context',
    payload: {
      approval_policy: 'never',
      sandbox_policy: { type: 'danger-full-access' },
      collaboration_mode: { mode: 'default' },
    },
  };
  if (agent === 'codex') f.rows = [meta(), context, nativeUser(expected)];
  else {
    const path = join(home, 'projects/demo', `${THREAD}.jsonl`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      JSON.stringify({ type: 'user', permissionMode: 'bypassPermissions', message: { content: expected } }),
    );
  }
  const report = await run(f);
  expect(report.failures, report.text).toBe(0);
  expect(report.text).toContain(`跳过（${other}，用 --agent ${other} 核对）`);
  expect(report.text).toContain('执行 s1 的 plan');
  if (agent === 'codex') {
    context.payload.approval_policy = 'on-request';
    expect((await run(f)).text).toMatch(/FAIL.*最大权限/);
    f.rows[f.rows.length - 1] = nativeUser(executionPrompt('# Plan\n', undefined));
    expect((await run(f)).text).toMatch(/FAIL.*第一条消息/);
  }
});

// ---- the execute prompt the account had (KI-113) ----

const PLANNING_RECORD = '/source/native-planning.jsonl';
const EXECUTED_AT = '2026-11-12T10:00:00.000Z';
const CUSTOM_EXECUTE = 'Issue #{{issueNumber}} {{issueTitle}} ({{issueId}}):\n\n{{plan}}{{planTranscriptNote}}\n\nRun the tests.';
/** What the session executing V1 of s1's plan starts with when the account's execute prompt is template. */
const executing = (template: string) =>
  composeLaunch({ message: { kind: 'execute', issue: { id: 'i1', number: 7, title: 'mixed' }, plan: '# Plan\n', transcriptPath: PLANNING_RECORD, template } }).text;

/**
 * s2 (agent) executes V1 of the plan s1 (the other Agent, skipped) wrote: the server kept stored as its
 * first message (origin execute), the agent's native record has received.
 */
function execution(agent: 'claude' | 'codex', received: string, stored = received) {
  const f = fixture();
  f.options.agent = agent;
  f.sessions[0]!.agent = agent === 'claude' ? 'codex' : 'claude';
  f.events.s1![0] = fixtureStart(1, THREAD, PLANNING_RECORD);
  f.sessions.push({ id: 's2', agent, previousSessionId: 's1', source: 'execute' } as Session);
  f.events.s2 = [fixtureStart(1, THREAD)];
  f.items.s2 = [message(1, stored, { sessionId: 's2', origin: 'execute' } as Partial<Item>)];
  f.versions.push({ id: 'v1', version: 1, sessionId: 's1', state: 'executed', decision: 'execute', decidedAt: EXECUTED_AT, executionSessionId: 's2' } as IssueItemVersion);
  const context = { type: 'turn_context', payload: { approval_policy: 'never', sandbox_policy: { type: 'danger-full-access' }, collaboration_mode: { mode: 'default' } } };
  if (agent === 'codex') f.rows = [meta(), context, nativeUser(received)];
  else {
    const path = join(home, 'projects/demo', `${THREAD}.jsonl`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ type: 'user', permissionMode: 'bypassPermissions', message: { content: received } }));
  }
  return f;
}

describe.each(['claude', 'codex'] as const)('execution with a custom execute prompt: %s', (agent) => {
  it('saved before the version was executed: the first message is composed from it and the issue', async () => {
    const f = execution(agent, executing(CUSTOM_EXECUTE));
    f.prompts[0] = { key: 'execute', content: CUSTOM_EXECUTE, customized: true, updatedAt: '2026-11-12T09:00:00.000Z' };
    const report = await run(f);
    expect(report.failures, report.text).toBe(0);
    expect(report.text).toContain('执行模板：账号自己的（2026-11-12T09:00:00.000Z 保存）');

    // The default prompt, as if the server had ignored the account's: not what the account asked for.
    const ignored = execution(agent, executing(CATALOG.execute.content));
    ignored.prompts[0] = f.prompts[0];
    expect((await run(ignored)).text).toMatch(/FAIL.*第一条消息与用账号的执行模板拼出的第一条消息/);
  });

  it('saved again after the version was executed: the first message is compared with the one the server kept', async () => {
    const later = { key: 'execute', content: 'Changed later: {{plan}}', customized: true, updatedAt: '2026-11-12T11:00:00.000Z' };
    const f = execution(agent, executing(CUSTOM_EXECUTE));
    f.prompts[0] = later;
    const report = await run(f);
    expect(report.failures, report.text).toBe(0);
    expect(report.text).toContain('执行模板在这一版执行（2026-11-12T10:00:00.000Z）之后改过（2026-11-12T11:00:00.000Z）');

    const lost = execution(agent, executing(CUSTOM_EXECUTE).trimEnd() + ' and lint.', executing(CUSTOM_EXECUTE));
    lost.prompts[0] = later;
    expect((await run(lost)).text).toMatch(/FAIL.*第一条消息与存下的执行提示词/);
  });
});
