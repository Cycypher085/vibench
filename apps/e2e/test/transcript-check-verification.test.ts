import { fixtureItems, fixtureRecord, fixtureStart, type TimelineFixture } from './support/session-record.ts';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Api } from '../src/api.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import type { IssueItem, IssueItemVersion, Item } from '../src/types.ts';

// check-transcripts on an issue with Agent verification (kb/docs/server-api.md "Agent 验证"): the
// session that did the work asked for verification, a verification session (source "verification") took
// over, a rework session the user added, then a second verification session. A verification session
// starts with the verification prompt the server rendered for the session that asked and kept as its
// first message, marked origin "verification"; it is checked the way a merge session is. The verdicts
// left artifacts among the issue's items, which are not versions of a plan. No claude runs here: the
// server is a stand-in and the records are written by the test.

const WORKING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000e1';
const CHECKING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000e2';
const REWORKING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000e3';
const RECHECKING_CLAUDE = '0b1c2d3e-0000-4000-8000-0000000000e4';
const TIME = '2026-10-25T10:00:00.000Z';
const FIRST_MESSAGE = '在 hello.txt 里写 hi，然后申请验证。\n';
const ASK_AGAIN = '再申请一次验证。';
const SUBMIT = '写好报告，交「不通过」。';
const REWORK = '\n  上一次验证没通过：{{issueId}} 修好之后再申请。 \n';
const RESUBMIT = '交「通过」。';
// Shaped like a verification prompt: its number, a path, backticks, blank lines, whitespace at both ends.
const VERIFICATION_1 =
  'You are the verification session of Vibench issue iss_1: hello\nThis is verification #1 of the issue.\n\n' +
  'Its summary: not found yet. Vibench is looking for it now; `/Users/me/.vibench/bin/vibench session 1` shows it once found.\n\n' +
  'Acceptance criteria:\n  hello.txt 的内容是 hi \n';
const VERIFICATION_2 = VERIFICATION_1.replace('verification #1', 'verification #2').replace('session 1', 'session 3');

let claudeDir: string;

beforeEach(() => {
  claudeDir = mkdtempSync(join(tmpdir(), 'vibench-transcript-verification-'));
});

afterEach(() => {
  rmSync(claudeDir, { recursive: true, force: true });
});

function recordAt(claudeSessionId: string, messages: string[]): void {
  const project = join(claudeDir, 'projects', '-tmp-hello');
  mkdirSync(project, { recursive: true });
  const entries = messages.flatMap((content) => [
    { type: 'user', message: { role: 'user', content }, permissionMode: 'bypassPermissions' },
    {
      type: 'assistant',
      message: { role: 'assistant', model: 'claude-sonnet-5', content: [{ type: 'text', text: '好' }] },
    },
  ]);
  writeFileSync(join(project, `${claudeSessionId}.jsonl`), entries.map((entry) => JSON.stringify(entry)).join('\n'));
}

interface VerificationCase {
  /** What claude received as the first message of the first verification session. */
  checkReceived?: string;
  /** The origin on the first message of the first verification session as the timeline shows it. */
  checkOrigin?: 'verification' | 'review' | undefined;
  source?: 'verification' | 'review';
  /** The --expect text. */
  expected?: string;
}

async function checkVerification(options: VerificationCase = {}) {
  recordAt(WORKING_CLAUDE, [FIRST_MESSAGE, ASK_AGAIN]);
  recordAt(CHECKING_CLAUDE, ['checkReceived' in options ? options.checkReceived! : VERIFICATION_1, SUBMIT]);
  recordAt(REWORKING_CLAUDE, [REWORK]);
  recordAt(RECHECKING_CLAUDE, [VERIFICATION_2, RESUBMIT]);

  const base = { seq: null, issueItemVersionId: null };
  let id = 0;
  const message = (sessionId: string, text: string, origin?: 'verification' | 'review'): Item => ({
    ...base,
    sessionId,
    id: ++id,
    kind: 'user_message',
    text,
    delivery: 'delivered',
    ...(origin ? { origin } : {}),
  });
  const items: Record<string, Item[]> = {
    ses_work: [message('ses_work', FIRST_MESSAGE), message('ses_work', ASK_AGAIN)],
    ses_check: [
      message('ses_check', VERIFICATION_1, 'checkOrigin' in options ? options.checkOrigin : 'verification'),
      message('ses_check', SUBMIT),
    ],
    ses_rework: [message('ses_rework', REWORK)],
    ses_recheck: [message('ses_recheck', VERIFICATION_2, 'verification'), message('ses_recheck', RESUBMIT)],
  };
  const started = (claudeSessionId: string) => [fixtureStart(1, claudeSessionId)];
  const events: Record<string, TimelineFixture[]> = {
    ses_work: started(WORKING_CLAUDE),
    ses_check: started(CHECKING_CLAUDE),
    ses_rework: started(REWORKING_CLAUDE),
    ses_recheck: started(RECHECKING_CLAUDE),
  };
  // Two submissions from before Reporter: the report and a screenshot, each submitted twice, so each an artifact with two versions.
  const artifactVersion = (itemId: string, version: number, sessionId: string): IssueItemVersion => ({
    id: `iiv_${itemId}_${version}`,
    issueItemId: itemId,
    version,
    filePath: null,
    sessionId,
    requestId: null,
    state: 'closed',
    annotations: [],
    decision: null,
    decidedAt: null,
    executionSessionId: null,
    file: { id: `fil_${itemId}_${version}`, path: `/tmp/evidence/${itemId}`, mime: 'image/png', size: 67, sha256: '0'.repeat(64) },
    createdAt: TIME,
    updatedAt: TIME,
  });
  const artifact = (itemId: string, name: string): IssueItem => ({
    id: itemId,
    issueId: 'iss_1',
    type: 'artifact',
    name,
    createdAt: TIME,
    updatedAt: TIME,
    versions: [artifactVersion(itemId, 1, 'ses_check'), artifactVersion(itemId, 2, 'ses_recheck')],
  });
  const sessions = [
    { id: 'ses_work', previousSessionId: null, source: 'start', name: 'execution', planMode: false, status: 'ended' },
    {
      id: 'ses_check',
      previousSessionId: 'ses_work',
      source: options.source ?? 'verification',
      name: 'custom-check-name',
      planMode: false,
      status: 'ended',
    },
    {
      id: 'ses_rework',
      previousSessionId: 'ses_check',
      source: 'manual',
      name: 'rework',
      planMode: false,
      status: 'ended',
    },
    {
      id: 'ses_recheck',
      previousSessionId: 'ses_rework',
      source: 'verification',
      name: 'verification',
      planMode: false,
      status: 'running',
    },
  ];
  const issue = {
    id: 'iss_1',
    title: '验证',
    status: 'pending_acceptance',
    createdAt: TIME,
    session: sessions[3],
    sessions,
  };
  const server = {
    projects: async () => [{ id: 'prj_1' }],
    issuesOf: async () => [issue],
    items: async (sessionId: string) => fixtureItems(items[sessionId], events[sessionId]),
    sessionRecord: async (sessionId: string) => fixtureRecord(events[sessionId]),
    preview: async () => FIRST_MESSAGE,
    issueItems: async () => [artifact('ii_report', 'report.md'), artifact('ii_screen', 'screen.png')],
    itemVersion: async () => {
      throw new Error('no version of an artifact is read');
    },
  };
  const report = await checkTranscripts(server as unknown as Api, {
    agent: 'claude',
    claudeDirs: [claudeDir],
    ...(options.expected === undefined ? {} : { expected: options.expected }),
  });
  return { ...report, text: report.lines.join('\n'), failed: report.lines.filter((line) => line.startsWith('FAIL')) };
}

const VERIFICATION_FIRST = '收到的第一条消息与验证提示词（时间线上 origin: verification 的第一条消息）逐字相同';

describe('check-transcripts：验证会话（source 为 verification）', () => {
  it('验证会话按自己的验证提示词核对第一条消息；之后的消息、新建的返工会话照旧核对；产物不当成 plan；全部通过', async () => {
    const report = await checkVerification();

    expect(report.failed).toEqual([]);
    expect(report.text).toContain('会话 ses_check：验证（接替 ses_work）');
    expect(report.text).toContain('会话 ses_recheck：验证（接替 ses_rework）');
    expect(report.text).toContain(`claude 会话 ${CHECKING_CLAUDE} ${VERIFICATION_FIRST}`);
    expect(report.text).toContain(`claude 会话 ${RECHECKING_CLAUDE} ${VERIFICATION_FIRST}`);
    expect(report.text).toContain('验证会话 ses_check 的第一条消息标着 origin: verification');
    expect(report.text).toContain('验证会话 ses_recheck 的第一条消息标着 origin: verification');
    expect(report.text).toContain('会话 ses_rework：新建会话 rework（接替 ses_check）');
    expect(report.text).toContain(`claude 会话 ${WORKING_CLAUDE} 收到的第一条消息与 Server 的预览逐字相同`);
    expect(report.text).not.toContain('plan 的版本');
  });

  it('claude 收到的验证提示词被改过（例如末尾的空白没了）：不通过，列出验证提示词和 claude 收到的', async () => {
    const report = await checkVerification({ checkReceived: VERIFICATION_1.trimEnd() });

    // The timeline's message did not arrive as it is either.
    expect(report.failed).toEqual([
      `FAIL claude 会话 ${CHECKING_CLAUDE} ${VERIFICATION_FIRST}`,
      'FAIL 时间线上显示已送达的消息，claude 都原样收到了',
    ]);
    expect(report.text).toContain(JSON.stringify(VERIFICATION_1));
    expect(report.text).toContain(JSON.stringify(VERIFICATION_1.trimEnd()));
  });

  it.each(['verification', 'review'] as const)('手动 %s 模板保留用户原文，不要求 origin，不按名字判断', async (source) => {
    const report = await checkVerification({ source, checkOrigin: undefined, expected: FIRST_MESSAGE });
    expect(report.failed).toEqual([]);
    expect(report.text).toContain('新建会话 custom-check-name');
    expect(report.text).toContain('用户新建会话时写的第一条消息');
  });

  it.each(['verification', 'review'] as const)('手动 %s 模板的首条正文丢失末尾空白仍失败', async (source) => {
    const report = await checkVerification({ source, checkOrigin: undefined, checkReceived: VERIFICATION_1.trimEnd() });
    expect(report.failed).toHaveLength(2);
    expect(report.failed[0]).toContain('用户新建会话时写的第一条消息');
  });

  it('自动 Review 仍按 origin 核对原文', async () => {
    const report = await checkVerification({ source: 'review', checkOrigin: 'review' });
    expect(report.failed).toEqual([]);
    expect(report.text).toContain('Code Review会话 ses_check 的第一条消息标着 origin: review');
  });

  it('自动验证的 origin 与 source 不符仍失败', async () => {
    const report = await checkVerification({ checkOrigin: 'review' });
    expect(report.failed[0]).toBe('FAIL 验证会话 ses_check 的第一条消息标着 origin: verification');
  });

  it('给了 --expect：只用来核对 Issue 的第一条消息，验证会话仍按自己的验证提示词核对', async () => {
    const report = await checkVerification({ expected: FIRST_MESSAGE });

    expect(report.failed).toEqual([]);
    expect(report.text).toContain(`claude 会话 ${WORKING_CLAUDE} 收到的第一条消息与给定的文本逐字相同`);
    expect(report.text).toContain(`claude 会话 ${CHECKING_CLAUDE} ${VERIFICATION_FIRST}`);
  });
});
