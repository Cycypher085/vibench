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

// check-transcripts on a worktree issue that was merged: a planning session, the session that
// executed its plan, then two merge sessions (source "merge"), each starting with the merge prompt
// the server rendered and kept as the first message, marked origin "merge". No claude runs here:
// the server is a stand-in and the records are written by the test.

const PLANNING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000c1';
const EXECUTING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000c2';
const MERGING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000c3';
const REMERGING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000c4';
const TIME = '2026-10-22T10:00:00.000Z';
const FIRST_MESSAGE = '  在 worktree 里建 hello.txt\n';
const PLAN = '# hello\n\n1. 建 hello.txt\n';
const PLAN_FILE = '/Users/me/.claude/plans/hello.md';
// Shaped like the default merge prompt: paths, backticks, blank lines, and whitespace at both ends.
const MERGE_PROMPT =
  'You are in the merge phase of Vibench issue iss_1: hello\n\n1. Commit any uncommitted changes.\n2. Rebase onto `main`: `git rebase main`.\n\nFinish with a report.  \n';
const REMERGE_PROMPT = MERGE_PROMPT.replace('Rebase onto', 'Rebase again onto');

let claudeDir: string;

beforeEach(() => {
  claudeDir = mkdtempSync(join(tmpdir(), 'vibench-transcript-merge-'));
});

afterEach(() => {
  rmSync(claudeDir, { recursive: true, force: true });
});

function recordAt(claudeSessionId: string, firstMessage: string, permissionMode = 'default'): string {
  const project = join(claudeDir, 'projects', '-tmp-worktree');
  mkdirSync(project, { recursive: true });
  const path = join(project, `${claudeSessionId}.jsonl`);
  const entries = [
    { type: 'user', message: { role: 'user', content: firstMessage }, permissionMode },
    {
      type: 'assistant',
      message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'text', text: '好' }] },
    },
  ];
  writeFileSync(path, entries.map((entry) => JSON.stringify(entry)).join('\n'));
  return path;
}

interface MergeCase {
  /** What claude received as the first message of the first merge session. */
  mergeReceived?: string;
  /** The origin on the first message of the first merge session as the timeline shows it. */
  mergeOrigin?: 'merge' | undefined;
  /** The session the executed version names as its execution. */
  executionSessionId?: string;
  /** The --expect text. */
  expected?: string;
}

async function checkMerge(options: MergeCase = {}) {
  const planningRecord = recordAt(PLANNING_CLAUDE, FIRST_MESSAGE, 'plan');
  recordAt(EXECUTING_CLAUDE, executionPrompt(PLAN, planningRecord), 'bypassPermissions');
  recordAt(MERGING_CLAUDE, 'mergeReceived' in options ? options.mergeReceived! : MERGE_PROMPT);
  recordAt(REMERGING_CLAUDE, REMERGE_PROMPT);

  const base = { seq: null, issueItemVersionId: null };
  const message = (sessionId: string, id: number, text: string, origin?: 'merge'): Item => ({
    ...base,
    sessionId,
    id,
    kind: 'user_message',
    text,
    delivery: 'delivered',
    ...(origin ? { origin } : {}),
  });
  const items: Record<string, Item[]> = {
    ses_plan: [
      message('ses_plan', 1, FIRST_MESSAGE),
      {
        ...base,
        sessionId: 'ses_plan',
        id: 2,
        kind: 'request',
        requestId: 'req_p1',
        toolName: 'ExitPlanMode',
        state: 'answered',
        input: { plan: PLAN, planFilePath: PLAN_FILE },
        issueItemVersionId: 'iiv_1',
      },
    ],
    ses_exec: [message('ses_exec', 3, executionPrompt(PLAN, planningRecord))],
    ses_merge: [message('ses_merge', 4, MERGE_PROMPT, 'mergeOrigin' in options ? options.mergeOrigin : 'merge')],
    ses_remerge: [message('ses_remerge', 5, REMERGE_PROMPT, 'merge')],
  };
  const started = (claudeSessionId: string) => [fixtureStart(1, claudeSessionId)];
  const events: Record<string, TimelineFixture[]> = {
    ses_plan: [
      ...started(PLANNING_CLAUDE),
      { kind: 'request', requestId: 'req_p1', toolUseId: 'toolu_p1' },
    ],
    ses_exec: started(EXECUTING_CLAUDE),
    ses_merge: started(MERGING_CLAUDE),
    ses_remerge: started(REMERGING_CLAUDE),
  };
  const version: IssueItemVersion = {
    id: 'iiv_1',
    issueItemId: 'ii_1',
    version: 1,
    filePath: PLAN_FILE,
    sessionId: 'ses_plan',
    requestId: 'req_p1',
    state: 'executed',
    annotations: [],
    decision: 'execute',
    decidedAt: TIME,
    executionSessionId: options.executionSessionId ?? 'ses_exec',
    createdAt: TIME,
    updatedAt: TIME,
  };
  const plan: IssueItem = {
    id: 'ii_1',
    issueId: 'iss_1',
    type: 'plan',
    createdAt: TIME,
    updatedAt: TIME,
    versions: [version],
  };
  const sessions = [
    { id: 'ses_plan', previousSessionId: null, source: 'start', planMode: true, status: 'ended' },
    { id: 'ses_exec', previousSessionId: 'ses_plan', source: 'execute', planMode: false, status: 'ended' },
    { id: 'ses_merge', previousSessionId: 'ses_exec', source: 'merge', planMode: false, status: 'ended' },
    { id: 'ses_remerge', previousSessionId: 'ses_merge', source: 'merge', planMode: false, status: 'running' },
  ];
  const issue = { id: 'iss_1', title: '合并', status: 'running', createdAt: TIME, session: sessions[3], sessions };
  const server = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async (sessionId: string) => fixtureItems(items[sessionId], events[sessionId]),
    sessionRecord: async (sessionId: string) => fixtureRecord(events[sessionId]),
    preview: async () => FIRST_MESSAGE,
    prompts: async () => defaultPrompts(),
    issueItems: async () => [plan],
    itemVersion: async () => ({ ...version, content: PLAN }),
  };
  const report = await checkTranscripts(server as unknown as Api, {
    agent: 'claude',
    claudeDirs: [claudeDir],
    ...(options.expected === undefined ? {} : { expected: options.expected }),
  });
  return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

const MERGE_FIRST = '收到的第一条消息与合并提示词（时间线上 origin: merge 的第一条消息）逐字相同';

describe('check-transcripts：合并会话（source 为 merge）', () => {
  it('合并会话按合并提示词核对第一条消息，不当成执行 plan 的会话；执行会话照旧核对；全部通过', async () => {
    const report = await checkMerge();

    expect(report.failed).toEqual([]);
    expect(report.text).toContain('会话 ses_exec：执行 ses_plan 的 plan（V1，req_p1）');
    expect(report.text).toContain('以最大权限执行 plan');
    expect(report.text).toContain('会话 ses_merge：合并（接替 ses_exec）');
    expect(report.text).toContain('会话 ses_remerge：合并（接替 ses_merge）');
    expect(report.text).toContain(`claude 会话 ${MERGING_CLAUDE} ${MERGE_FIRST}`);
    expect(report.text).toContain(`claude 会话 ${REMERGING_CLAUDE} ${MERGE_FIRST}`);
    expect(report.text).toContain('合并会话 ses_merge 的第一条消息标着 origin: merge');
    expect(report.text).not.toContain('没找到是哪一版');
  });

  it('claude 收到的合并提示词被改过（例如末尾的空白没了）：不通过，列出合并提示词和 claude 收到的', async () => {
    const report = await checkMerge({ mergeReceived: MERGE_PROMPT.trimEnd() });

    // The timeline's message did not arrive as it is either.
    expect(report.failed).toEqual([
      `FAIL claude 会话 ${MERGING_CLAUDE} ${MERGE_FIRST}`,
      'FAIL 时间线上显示已送达的消息，claude 都原样收到了',
    ]);
    expect(report.text).toContain(JSON.stringify(MERGE_PROMPT));
    expect(report.text).toContain(JSON.stringify(MERGE_PROMPT.trimEnd()));
  });

  it('合并会话的第一条消息没有标着 origin: merge：不通过', async () => {
    const report = await checkMerge({ mergeOrigin: undefined });

    expect(report.failed).toContain('FAIL 合并会话 ses_merge 的第一条消息标着 origin: merge');
  });

  it('给了 --expect：只用来核对 Issue 的第一条消息，合并会话仍按自己的合并提示词核对', async () => {
    const report = await checkMerge({ expected: FIRST_MESSAGE });

    expect(report.failed).toEqual([]);
    expect(report.text).toContain(`claude 会话 ${PLANNING_CLAUDE} 收到的第一条消息与给定的文本逐字相同`);
    expect(report.text).toContain(`claude 会话 ${MERGING_CLAUDE} ${MERGE_FIRST}`);
  });

  it('执行 plan 的核对不变：没有哪一版的 executionSessionId 指向执行会话，仍不通过；合并会话不受影响', async () => {
    const report = await checkMerge({ executionSessionId: 'ses_other' });

    expect(report.failed.join('\n')).toContain('会话 ses_exec 执行的那一版 plan 在 Issue 的 plan 里');
    expect(report.failed.join('\n')).not.toContain('ses_merge');
    expect(report.failed.join('\n')).not.toContain('ses_remerge');
  });
});
