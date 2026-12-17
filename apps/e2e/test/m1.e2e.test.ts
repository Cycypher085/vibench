import { givenAnswers, listedQuestions } from '../src/answers.ts';
import { reporterScenarios } from './support/reporter-scenarios.ts';
// The M1 verification scenarios against the real server, the compiled dispatcher and the real claude.
// Requires VIBENCH_E2E=1 and no Claude skip switch. See apps/e2e/AGENTS.md.
//
// Everything is done through the server's HTTP API, the way the web will do it. What claude
// received is read from claude's own session records, never from what the server or the
// dispatcher recorded.
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FRUITS, textPng } from '../src/png.ts';
import { summarize } from '../src/api.ts';
import { NOAUTH_DIR } from '../src/artifacts.ts';
import { runCliAsync, sessionVariables } from '../src/cli.ts';
import { type Revision, composeLaunch, composeReply } from '@vibench/prompts';
import { MODEL } from '../src/dispatcher.ts';
import { Harness, MAIN_DISPATCHER, describeProcesses } from '../src/harness.ts';
import { isAlive, processesUnder } from '../src/processes.ts';
import { TcpProxy } from '../src/proxy.ts';
import { sessionNote } from '../src/session-note.ts';
import {
  DEFAULT_CLAUDE_DIR,
  type ToolResult,
  type TranscriptEntry,
  assistantTexts,
  findTranscript,
  imagesOf,
  readTranscript,
  textOf,
  toolResults,
  toolUses,
  userInputs,
  userMessages,
  userTexts,
} from '../src/transcript.ts';
import { executionPrompt } from '../src/plan-review.ts';
import { killServer, relaunchServer } from '../src/server.ts';
import { checkTranscripts } from '../src/transcript-check.ts';
import type {
  AskedQuestion,
  Issue,
  Item,
  ItemOf,
  PlanReview,
  QuestionSubmission,
  Session,
} from '../src/types.ts';
import { sleep, waitFor } from '../src/wait.ts';
import { e2eSelection } from '../src/selection.ts';

const ENABLED = e2eSelection().claude;
const MINUTE = 60_000;

/** What a session working when its dispatcher restarted is resumed with (@vibench/prompts). */
const CONTINUE_PROMPT = composeReply({ kind: 'continue' });

/** What claude gets for a plan sent back: the reason it is denied with, or a message once it no longer waits (detached). */
function revisionText(review: Revision, detached: boolean): string {
  return composeReply({ kind: 'revision', agent: 'claude', native: true, detached, review });
}

/** Leading and trailing whitespace, blank lines, Chinese and characters that tend to get escaped. */
const S1_DESCRIPTION =
  '\n  \n这是 Vibench 端到端检查 S1。\n\n请只回复一个词：收到\n\n' +
  '特殊字符：<tag> & "双引号" \'单引号\' `反引号` $HOME ${x} \\n %s {{x}} 🙂 ｜全角｜\t\n\n  ';

/** Makes claude ask three questions in one call, the second one multi select, and sum up what comes back. */
const S3_DESCRIPTION = [
  '这是 Vibench 端到端检查 S3。',
  '用 AskUserQuestion 工具一次问我下面三个问题，三题放在同一次调用里，不要分几次问：',
  '第 1 题，单选：「函数命名用哪种风格？」选项是 camelCase 和 snake_case。',
  '第 2 题，可多选（multiSelect 设为 true）：「提交前要跑哪些检查？」选项是 单元测试、类型检查、lint。',
  '第 3 题，单选：「缩进用什么？」选项是 2 个空格 和 4 个空格。',
  '拿到回答或者我的回复之后，用一两句话复述你收到的内容，然后结束。不要修改文件，不要再调用 AskUserQuestion。',
].join('\n');

/** Makes claude write a plan with a list right away, and act on the annotations without asking either. */
const S5_DESCRIPTION = [
  '这是 Vibench 端到端检查 S5。',
  '任务：在仓库根目录新建文件 greet.js，导出函数 greet(name)，返回字符串 `你好，${name}`。',
  '直接写 plan，不要用 AskUserQuestion 提问。plan 里用列表写出步骤，至少三条，每条一行。',
  '收到修改意见后，改好 plan 直接再次提交，不要提问。',
].join('\n');

/**
 * Two annotations on a plan claude wrote, the way the review page makes them: one across two list
 * items that follow each other (the quote holds the line break between them, not the list markers),
 * one on the first line. And a comment on the plan as a whole.
 */
function annotate(plan: string): PlanReview {
  const lines = plan.split('\n');
  const listItem = /^\s*(?:[-*+]|\d+[.)])\s+/;
  const index = lines.findIndex((line, i) => listItem.test(line) && listItem.test(lines[i + 1] ?? ''));
  expect(index, `two list items one after the other in the plan:\n${plan}`).toBeGreaterThanOrEqual(0);
  const [one, two] = [lines[index]!, lines[index + 1]!];
  const firstLine = lines.find((line) => line.trim() !== '')!;
  const shown = (line: string) => line.replace(listItem, '').replace(/^#+\s*/, '');
  const time = new Date().toISOString();
  const annotation = (id: string, quote: string, start: number, end: number, comment: string) => ({
    id,
    quote,
    start,
    end,
    comment,
    createdAt: time,
    updatedAt: time,
  });
  return {
    annotations: [
      annotation(
        'ann_items',
        `${shown(one)}\n${shown(two)}`,
        plan.indexOf(one),
        plan.indexOf(two) + two.length,
        '这两步合成一步。\n  顺手在 README.md 里加一行说明。 ',
      ),
      annotation(
        'ann_first',
        shown(firstLine),
        plan.indexOf(firstLine),
        plan.indexOf(firstLine) + firstLine.length,
        '在 plan 末尾加一节「验证」：用 node -e 调一次 greet 看输出。',
      ),
    ],
    comment: '  整体可以。\n改好之后直接再提交 plan，不要提问。\n',
  };
}

/**
 * Three steps, the second one long enough to be running when the dispatcher is killed. Its effect
 * shows only at its end, so a command that was cut off leaves nothing behind.
 */
const S15_DESCRIPTION = [
  '这是 Vibench 端到端检查 S15。依次做下面三步，每一步单独用一次工具调用，不要合并，不要放到后台，不要提问：',
  '1. 用 Write 工具新建文件 step1.txt，内容是 one',
  '2. 用 Bash 工具运行这一条命令，不要改动它：`sleep 20; echo two > step2.txt`',
  '3. 用 Write 工具新建文件 step3.txt，内容是 three',
  '三步都做完后只回复：完成',
  '如果中途被打断、之后让你继续，先看哪几步已经做完，只补做没做完的。',
].join('\n');

/** A command long enough for the server to be killed under it, then a question whose answer decides the reply. */
const S14_DESCRIPTION = [
  '这是 Vibench 端到端检查 S14。依次做下面三步，不要合并，不要放到后台：',
  '1. 用 Bash 工具运行这一条命令，不要改动它：`sleep 10; echo ready`',
  '2. 用 AskUserQuestion 工具问我一个单选题：「用哪种颜色？」两个选项：红、蓝。只问这一次。',
  '3. 拿到回答后只回复一句：颜色是 X。X 换成我回答的原话。',
].join('\n');

/** The first session of S18: a number to remember, then a command long enough to be at work when a session is added. */
const S18_DESCRIPTION = [
  '这是 Vibench 端到端检查 S18。记住数字 5813，先不用回复。',
  '用 Bash 工具运行这一条命令，不要改动它，不要放到后台：`sleep 20; echo first-done`',
  '命令结束后只回复：完成',
].join('\n');
const S18_NAME = 'rework 复核';
const S18_TITLE = '核对会话说明';
/**
 * What the user writes as the first message of the session added in S18: whitespace at both ends,
 * braces the server must not fill in, characters that tend to get escaped. It asks for what only the
 * session note in the system instructions says.
 */
const S18_PROMPT = [
  '',
  '  这是 Vibench 端到端检查 S18 的新建会话。',
  '只根据你的系统说明回答，不要调用任何工具，不要读文件。按下面的格式回三行，不要别的内容：',
  'ISSUE=<你所属的 Issue 的 ID>',
  'INDEX=<你是这个 Issue 的第几条会话，只写数字>',
  'PREVIOUS=<前面那条会话的记录文件，完整路径原样写出>',
  '',
  '（下面这一行只用来检查原样发送，不用理会）',
  '{{issueId}} {{ sessionIndex }} $HOME ${x} `反引号` "双引号" 🙂\t',
  '  ',
].join('\n');
/** Keeps the main session of S18 at work while the earlier session is asked. */
const S18_MAIN_WORK =
  '用 Bash 工具运行这一条命令，不要改动它，不要放到后台：`sleep 20; echo main-done`\n命令结束后只回复：完成';
const S18_OLD_QUESTION = '不用再运行那条命令。我让你记住的数字是多少？只回复数字。';
const S18_OLD_AGAIN = '再说一遍那个数字，只回复数字。';

describe.skipIf(!ENABLED)('M1 联调：真实的 Server、编译出的 Dispatcher 和真实的 claude', () => {
  let h: Harness;
  /** What claude received in S1, for S2 to compare with. */
  let s1Received: string | undefined;

  beforeAll(async () => {
    const startedAt = Date.now();
    h = await Harness.start();
    const claude = (await h.api.device(MAIN_DISPATCHER))?.claude;
    const setup = {
      node: process.version,
      claude: claude?.version,
      model: MODEL || '(default)',
      readyMs: Date.now() - startedAt,
    };
    console.log(`logs: ${h.run.logDir}\nrun directory: ${h.run.root}\n${JSON.stringify(setup)}`);
    note('setup', setup);
  });

  afterAll(async () => {
    if (!h) return;
    const cleanup = await h.teardown();
    note('cleanup', { ...cleanup, rootRemoved: !existsSync(h.run.root) });
    expect(cleanup.remaining, describeProcesses(cleanup.remaining).join('\n')).toEqual([]);
    expect(existsSync(h.run.root)).toBe(false);
  });

  /** Observations worth keeping beyond pass or fail, written to notes.jsonl in the log directory. */
  function note(scenario: string, data: Record<string, unknown>) {
    appendFileSync(join(h.run.logDir, 'notes.jsonl'), `${JSON.stringify({ scenario, ...data })}\n`);
  }

  async function transcriptOf(claudeSessionId: string, claudeDir?: string): Promise<TranscriptEntry[]> {
    const path = await waitFor(`claude's record of session ${claudeSessionId}`, () =>
      findTranscript(claudeSessionId, claudeDir),
    );
    return readTranscript(path);
  }

  async function claudeSessionIdOf(sessionId: string): Promise<string> {
    const session = await h.api.waitForSession(sessionId, 'claude reported its session id', (s) =>
      Boolean(s.agentSessionId),
    );
    return session.agentSessionId!;
  }

  /** The record its agent reported when it started, which the next sessions' notes point to. */
  async function recordOf(sessionId: string): Promise<string> {
    const started = await waitFor(`session ${sessionId} to report its record`, async () =>
      (await h.api.sessionRecord(sessionId))?.transcriptPath,
    );
    return started;
  }

  /** POST can return the device's timeline entry before Claude acknowledges the input. */
  async function sendAndCheckDelivery(sessionId: string, text: string) {
    const sent = await h.api.sendMessage(sessionId, text);
    expect(sent).toMatchObject({ kind: 'user_message', text });
    const message = await h.api.waitForItem(sessionId, 'user_message', {
      match: (item) => item.id === sent.id && item.delivery !== 'pending',
    });
    expect(message).toMatchObject({ text, delivery: 'delivered' });
    return message;
  }

  async function itemsAfter(sessionId: string, afterId: number): Promise<Item[]> {
    return (await h.api.items(sessionId)).filter((item) => item.id > afterId);
  }

  /**
   * Stops the shared server in order and starts it again with its environment changed (undefined: the
   * variable removed). The dispatcher reconnects on its own, as in S14.
   */
  async function restartServer(change: Record<string, string | undefined>): Promise<void> {
    await h.server.child.stop('SIGTERM');
    for (const [name, value] of Object.entries(change)) {
      if (value === undefined) delete h.server.env[name];
      else h.server.env[name] = value;
    }
    await relaunchServer(h.run, h.server);
    // The push channel went with the old process.
    await h.push.open();
    await h.api.waitForDevice(MAIN_DISPATCHER, true, 90_000);
  }

  /** Starts an issue in which claude asks the three questions of S3, and waits for the request. */
  async function askThreeQuestions(name: string) {
    const project = await h.project(name);
    const { issue, startError } = await h.api.createIssue(project.id, {
      title: name,
      description: S3_DESCRIPTION,
      start: true,
    });
    expect(startError).toBeNull();
    const sessionId = issue.session!.id;
    const request = await h.api.waitForItem(sessionId, 'request', { match: (item) => item.state === 'pending' });
    expect(request.toolName).toBe('AskUserQuestion');
    const questions = request.input.questions as AskedQuestion[];
    expect(questions.map((question) => question.multiSelect === true)).toEqual([false, true, false]);
    expect(request.toolUseId).toBeTruthy();
    return { issue, sessionId, request, questions, toolUseId: request.toolUseId! };
  }

  /** The timeline and claude's own record once the turn in which the question was answered has ended. */
  async function afterAnswer(sessionId: string, request: ItemOf<'request'>, toolUseId: string) {
    const end = await h.api.waitForTurnEnd(sessionId, request.id);
    const timeline = await h.api.items(sessionId);
    const transcript = await transcriptOf(await claudeSessionIdOf(sessionId));
    return {
      end,
      timeline,
      request: timeline.find((item) => item.id === request.id),
      call: timeline.find((item) => item.kind === 'tool_call' && item.toolUseId === toolUseId),
      replies: timeline.filter((item) => item.id > request.id && item.kind === 'assistant_text'),
      received: toolResults(transcript).filter((result) => result.toolUseId === toolUseId),
    };
  }

  it('S1 创建 Issue 并启动，未填额外验收要求：claude 收到的第一条用户消息与 description 一字不差', async () => {
    const project = await h.project('s1');
    const { issue, startError } = await h.api.createIssue(project.id, {
      title: 'S1',
      description: S1_DESCRIPTION,
      start: true,
    });
    expect(startError).toBeNull();
    expect(issue.status).toBe('running');
    const sessionId = issue.session!.id;

    const end = await h.api.waitForTurnEnd(sessionId);
    expect(end.outcome).toBe('completed');

    const [first] = userMessages(await transcriptOf(await claudeSessionIdOf(sessionId)));
    s1Received = first && textOf(first);
    note('S1', { received: s1Received });
    expect(s1Received).toBe(S1_DESCRIPTION);
    expect(first!.permissionMode).toBe('bypassPermissions');
  });

  it('S2 勾选 plan mode 启动：发送内容与未勾选时相同，会话处于 plan mode', async () => {
    const project = await h.project('s2');
    const { issue, startError } = await h.api.createIssue(project.id, {
      title: 'S2',
      description: S1_DESCRIPTION,
      initialKind: 'planning', planMode: true,
      start: true,
    });
    expect(startError).toBeNull();
    const sessionId = issue.session!.id;
    expect(issue.session!.planMode).toBe(true);

    // claude reports its permission mode when it starts ...
    // The initial item precedes system/init; wait for its permission-mode update.
    const started = await h.api.waitForItem(sessionId, 'session_started', {
      match: (item) => item.permissionMode !== undefined,
    });
    expect(started.permissionMode).toBe('plan');
    // ... and records it with the message it received.
    const [first] = userMessages(await transcriptOf(await claudeSessionIdOf(sessionId)));
    const received = first && textOf(first);
    note('S2', { received, permissionMode: first?.permissionMode });
    expect(received).toBe(S1_DESCRIPTION);
    if (s1Received !== undefined) expect(received).toBe(s1Received);
    expect(first!.permissionMode).toBe('plan');

    // Let the turn come to rest: a reply, or a plan waiting for approval (which M1 cannot give).
    await waitFor('the plan-mode turn to end or ask for approval', async () =>
      (await h.api.items(sessionId)).find((item) => item.kind === 'turn_end' || item.kind === 'request'),
    );
  });

  it('S2a 填写额外验收要求后启动：claude 收到的内容等于预览接口返回的 text', async () => {
    const description = '这是 Vibench 端到端检查 S2a。\n请只回复一个词：好的\n';
    const extraRequirements = '  回复里只有一个词\n不调用任何工具  ';
    const project = await h.project('s2a');

    const preview = await h.api.ok<{ text: string }>('POST', '/api/issues/preview', {
      description,
      extraRequirements,
    });
    // Additional requirements belong in the system note, never in the first message.
    expect(preview.text).toBe(description);

    const { issue, startError } = await h.api.createIssue(project.id, {
      title: 'S2a',
      description,
      extraRequirements,
      start: true,
    });
    expect(startError).toBeNull();
    const sessionId = issue.session!.id;
    expect((await h.api.ok<{ text: string }>('GET', `/api/issues/${issue.id}/preview`)).text).toBe(preview.text);

    const end = await h.api.waitForTurnEnd(sessionId);
    expect(end.outcome).toBe('completed');
    const [first] = userMessages(await transcriptOf(await claudeSessionIdOf(sessionId)));
    note('S2a', { received: first && textOf(first) });
    expect(first && textOf(first)).toBe(preview.text);
  });

  it('补充 1 追加消息：回合结束后发一条消息，claude 在同一个会话里回答', async () => {
    const project = await h.project('followup');
    const first = '记住数字 4096。只回复一个字：好';
    const second = '我让你记住的数字是多少？只回复数字。';
    const { issue } = await h.api.createIssue(project.id, { title: '追加消息', description: first, start: true });
    const sessionId = issue.session!.id;
    expect((await h.api.waitForTurnEnd(sessionId)).outcome).toBe('completed');
    const claudeSessionId = await claudeSessionIdOf(sessionId);

    const mark = await h.api.lastItemId(sessionId);
    await sendAndCheckDelivery(sessionId, second);
    const end = await h.api.waitForTurnEnd(sessionId, mark);
    expect(end.outcome).toBe('completed');

    const answers = (await itemsAfter(sessionId, mark)).filter((item) => item.kind === 'assistant_text');
    expect(answers.map((item) => item.text).join('\n')).toContain('4096');
    expect((await h.api.session(sessionId)).agentSessionId).toBe(claudeSessionId);
    // Both messages are in one claude session, and the answer is too.
    const transcript = await transcriptOf(claudeSessionId);
    expect(userTexts(transcript)).toEqual([first, second]);
    expect(assistantTexts(transcript).at(-1)).toContain('4096');
  });

  it('补充 2 回合进行中打断：这个回合的结果是"用户打断"，被打断的工具调用未完成，Issue 不变成"出错"', async () => {
    const since = Date.now();
    const project = await h.project('interrupt-busy');
    const { issue } = await h.api.createIssue(project.id, {
      title: '回合进行中打断',
      // Claude Code 2.1.283 refuses to run a command that starts with `sleep 30` (measured: "Blocked:
      // standalone sleep 30", "Blocked: sleep 30 followed by: echo done"); `sleep 20` still runs.
      // A refused call is over before the interrupt, which then would not hit a running tool.
      description: '用 Bash 工具运行命令 `sleep 20; echo done`，命令结束后只回复：完成',
      start: true,
    });
    const sessionId = issue.session!.id;
    const tool = await h.api.waitForItem(sessionId, 'tool_call', {
      match: (item) => item.name === 'Bash' && item.summary.includes('sleep'),
    });
    await sleep(2000);
    expect((await h.api.items(sessionId)).find((item) => item.id === tool.id)).toMatchObject({ state: 'running' });

    const interrupted = await h.api.interrupt(sessionId);
    expect(interrupted.status).toBe('running');
    const end = await h.api.waitForTurnEnd(sessionId, tool.id);
    const after = await itemsAfter(sessionId, tool.id - 1);
    note('补充 2', { items: after.map(summarize) });
    expect(end).toMatchObject({ outcome: 'interrupted', subtype: 'error_during_execution' });
    expect(after.map((item) => item.kind)).toEqual(['tool_call', 'interrupt', 'turn_end']);
    expect(after[0]).toMatchObject({ kind: 'tool_call', state: 'unfinished' });

    const current = await h.api.issue(issue.id);
    expect(current.status).toBe('running');
    expect(current.errorText).toBeNull();
    expect(current.session!.status).toBe('running');
    expect(h.push.issueStatuses(issue.id, since)).not.toContain('error');
  });

  it('补充 3 空闲时打断：立即成功，之后没有 result，下一个回合照常结束，Issue 不变成"出错"', async () => {
    const since = Date.now();
    const project = await h.project('interrupt-idle');
    const { issue } = await h.api.createIssue(project.id, {
      title: '空闲时打断',
      description: '只回复一个字：好',
      start: true,
    });
    const sessionId = issue.session!.id;
    expect((await h.api.waitForTurnEnd(sessionId)).outcome).toBe('completed');
    await h.api.waitForSession(sessionId, 'idle', (s) => !s.busy);

    const mark = await h.api.lastItemId(sessionId);
    const startedAt = Date.now();
    await h.api.interrupt(sessionId);
    const took = Date.now() - startedAt;
    await sleep(8000);

    const quiet = await itemsAfter(sessionId, mark);
    note('补充 3', { interruptMs: took, itemsAfterInterrupt: quiet.map(summarize) });
    expect(took).toBeLessThan(5000);
    expect(quiet).toEqual([]);
    expect((await h.api.issue(issue.id)).status).toBe('running');

    // The next turn ends with its own result, which is not taken for the interrupted one.
    const beforeSend = await h.api.lastItemId(sessionId);
    await h.api.sendMessage(sessionId, '只回复一个字：好');
    const end = await h.api.waitForTurnEnd(sessionId, beforeSend);
    expect(end.outcome).toBe('completed');
    expect((await itemsAfter(sessionId, mark)).filter((item) => item.kind === 'turn_end')).toHaveLength(1);
    expect((await h.api.issue(issue.id)).status).toBe('running');
    expect(h.push.issueStatuses(issue.id, since)).not.toContain('error');
  });

  it('补充 6 回合中追加：原文已送达、同一回合回应，queued_command 只计一次', async () => {
    const project = await h.project('mid-turn');
    // As in supplement 2, sleep 30 is refused by Claude Code; sleep 20 runs long enough to append.
    const description = '用 Bash 工具运行命令 `sleep 20; echo done`，命令结束后只回复：完成。我在你工作时追加的消息也要照做。';
    const { issue } = await h.api.createIssue(project.id, { title: '回合中追加', description, start: true });
    const sessionId = issue.session!.id;
    const tool = await h.api.waitForItem(sessionId, 'tool_call', {
      match: (item) => item.name === 'Bash' && item.summary.includes('sleep'),
    });
    await sleep(2000);
    expect((await h.api.items(sessionId)).find((item) => item.id === tool.id)).toMatchObject({ state: 'running' });
    const token = randomUUID();
    const appended = `另外，回复里带上暗号 ${token}`;
    const startedAt = Date.now();
    const sent = await sendAndCheckDelivery(sessionId, appended);
    const deliveryMs = Date.now() - startedAt;
    const end = await h.api.waitForTurnEnd(sessionId, tool.id);
    const after = await itemsAfter(sessionId, tool.id - 1);
    const entries = await transcriptOf(await claudeSessionIdOf(sessionId));
    const inputs = userInputs(entries);
    const report = await checkTranscripts(h.api, { agent: 'claude', claudeDirs: [DEFAULT_CLAUDE_DIR], runRoot: h.run.root, title: '回合中追加' });
    note('补充 6', { deliveryMs, sent, items: after.map(summarize), inputs, report });
    expect(end.outcome).toBe('completed');
    expect((await h.api.items(sessionId)).filter((item) => item.kind === 'turn_end')).toHaveLength(1);
    expect(after.filter((item) => item.kind === 'assistant_text').map((item) => item.text).join('\n')).toContain(token);
    expect(inputs.filter((input) => input.text === appended)).toEqual([{ text: appended, midTurn: true }]);
    expect(userTexts(entries)).toEqual([description, appended]);
    expect(report.failures).toBe(0);
    expect(report.lines.join('\n')).toContain('回合中途收到的');
  });

  it(
    'S13 重启 Dispatcher（SIGTERM）：等待中的提问不作废，会话暂停连接，不起 claude；在卡片上回答，回答带着恢复会话到 claude，它照答案继续',
    async () => {
      const since = Date.now();
      const project = await h.project('restart-term');
      const { issue } = await h.api.createIssue(project.id, {
        title: '重启 Dispatcher',
        description: '记住数字 7421。只回复一个字：好',
        start: true,
      });
      const sessionId = issue.session!.id;
      expect((await h.api.waitForTurnEnd(sessionId)).outcome).toBe('completed');
      const claudeSessionId = await claudeSessionIdOf(sessionId);
      // claude is waiting for an answer when the dispatcher goes away.
      await h.api.sendMessage(
        sessionId,
        [
          '用 AskUserQuestion 工具问我一个单选题：「喜欢猫还是狗？」两个选项：猫、狗。',
          '拿到回答后只回复一句：你的回答是 X，我记住的数字是 Y。X 换成我回答的原话，Y 换成我让你记住的数字。不要再提问。',
        ].join('\n'),
      );
      const request = await h.api.waitForItem(sessionId, 'request', { match: (item) => item.state === 'pending' });
      const questions = request.input.questions as AskedQuestion[];

      const exit = await h.dispatcher.stop('SIGTERM');
      expect(exit.code).toBe(0);
      await h.api.waitForDevice(MAIN_DISPATCHER, false);

      // The dispatcher is gone: the session is interrupted, and the question stands.
      const stopped = await h.api.session(sessionId);
      const stoppedTimeline = await h.api.items(sessionId);
      expect(stopped).toMatchObject({ status: 'interrupted', endReason: 'shutdown', canResume: true });
      expect((await h.api.issue(issue.id)).status).toBe('running');
      expect(stoppedTimeline.find((item) => item.id === request.id)).toMatchObject({
        state: 'pending',
        detached: true,
      });
      expect(stoppedTimeline.filter((item) => item.kind === 'tool_call' && item.state === 'running')).toEqual([]);
      expect(stoppedTimeline.at(-1)?.kind).toBe('session_interrupted');

      // It is back. claude was waiting for the user, so the server keeps the session paused: no
      // claude is started, the interruption says so. Nobody touches anything.
      await h.startMainDispatcher();
      await sleep(3000);
      expect(await h.api.session(sessionId)).toMatchObject({
        status: 'interrupted',
        paused: true,
        canResume: true,
        agentSessionId: claudeSessionId,
      });
      expect(processesUnder(project.path)).toEqual([]);
      const waiting = await h.api.items(sessionId);
      expect(
        waiting
          .filter((item) => item.id > request.id)
          .map((item) => [item.kind, item.kind === 'session_interrupted' ? item.reason : undefined]),
      ).toEqual([['session_interrupted', 'paused']]);
      expect(waiting.find((item) => item.id === request.id)).toMatchObject({ state: 'pending', detached: true });

      // Answered on its card like any question. What the user wrote goes out exactly as written.
      const own = '  狗，\n最好是柴犬 ';
      const submission: QuestionSubmission = { answers: [{ question: 0, labels: [], custom: own }] };
      const answered = await h.api.answer(sessionId, request.requestId, submission);
      expect(answered).toMatchObject({ state: 'answered', answer: submission, detached: true });
      const message = await h.api.waitForItem(sessionId, 'user_message', {
        afterId: request.id,
        match: (item) => item.origin === 'question_answer',
      });
      const expected = composeReply({ kind: 'answers', agent: 'claude', detached: true, questions: listedQuestions(questions), answers: givenAnswers(submission) });
      expect(message.text).toBe(expected);
      const end = await h.api.waitForTurnEnd(sessionId, message.id);
      expect(end.outcome).toBe('completed');

      const after = await itemsAfter(sessionId, request.id);
      const replies = after.filter((item) => item.kind === 'assistant_text').map((item) => item.text);
      note('S13 SIGTERM', {
        stopped,
        afterRequest: after.map(summarize),
        message: message.text,
        replies,
      });
      expect(after.find((item) => item.id === message.id)).toMatchObject({ delivery: 'delivered' });
      // claude went on from the answer, in the conversation it had before, and did not ask again.
      expect(replies.join('\n')).toContain('柴犬');
      expect(replies.join('\n')).toContain('7421');
      expect(after.filter((item) => item.kind === 'request')).toEqual([]);
      expect(after.filter((item) => item.kind === 'session_interrupted')).toHaveLength(1);
      expect(h.push.issueStatuses(issue.id, since)).not.toContain('error');
      // claude's own record: the message is there word for word, in the same claude session.
      expect((await h.api.session(sessionId)).agentSessionId).toBe(claudeSessionId);
      expect(userTexts(await transcriptOf(claudeSessionId))).toContain(expected);
    },
    8 * MINUTE,
  );

  it(
    'S13 Dispatcher 被强制结束后重启（SIGKILL）：claude 不残留；被杀前的事件都在；会话暂停连接，发消息时带着它恢复，记得之前的对话',
    async () => {
      const project = await h.project('restart-kill');
      const { issue } = await h.api.createIssue(project.id, {
        title: '强制结束 Dispatcher',
        description: '记住数字 5813。只回复一个字：好',
        start: true,
      });
      const sessionId = issue.session!.id;
      const firstEnd = await h.api.waitForTurnEnd(sessionId);
      expect(firstEnd.outcome).toBe('completed');
      const claudeSessionId = await claudeSessionIdOf(sessionId);
      expect(processesUnder(project.path).length).toBeGreaterThan(0);
      const before = await h.api.items(sessionId);

      await h.dispatcher.stop('SIGKILL');
      await h.api.waitForDevice(MAIN_DISPATCHER, false);
      // Without the dispatcher, claude's input is closed; an idle claude goes away on its own.
      const orphans = await waitFor(
        'claude to exit after the dispatcher was killed',
        () => processesUnder(project.path).length === 0,
        {
          timeoutMs: 15_000,
        },
      ).then(
        () => [],
        () => describeProcesses(processesUnder(project.path)),
      );
      note('S13 SIGKILL', { orphans });
      expect.soft(orphans, 'claude processes left behind by the killed dispatcher').toEqual([]);

      // The restarted dispatcher reports the end nobody saw (lost). claude was idle, so the server
      // keeps the session paused and starts no claude.
      await h.startMainDispatcher();
      const interrupted = await h.api.waitForItem(sessionId, 'session_interrupted');
      expect(interrupted.reason).toBe('paused');
      await sleep(3000);
      expect(await h.api.session(sessionId)).toMatchObject({ status: 'interrupted', paused: true, agentSessionId: claudeSessionId });
      expect(processesUnder(project.path)).toEqual([]);
      expect((await h.api.issue(issue.id)).status).toBe('running');

      // The replica retains the earlier timeline and appends exactly one interruption.
      const timeline = await h.api.items(sessionId);
      expect(timeline.slice(0, before.length)).toEqual(before);
      expect(timeline.slice(before.length)).toEqual([expect.objectContaining({ kind: 'session_interrupted', reason: 'paused' })]);
      expect(await h.api.session(sessionId)).toMatchObject({ endReason: 'lost' });

      // The user's message goes along with the resume, as the web sends it to a paused session.
      await recall(sessionId, claudeSessionId, '5813');
    },
    6 * MINUTE,
  );

  /** Asks the resumed claude something only the earlier conversation can answer; a paused session is resumed with the question. */
  async function recall(sessionId: string, claudeSessionId: string, remembered: string) {
    const mark = await h.api.lastItemId(sessionId);
    const question = '我让你记住的数字是多少？只回复数字。';
    expect((await h.api.resume(sessionId, question)).startError).toBeNull();
    const end = await h.api.waitForTurnEnd(sessionId, mark);
    expect(end.outcome).toBe('completed');

    const answer = (await itemsAfter(sessionId, mark))
      .filter((item) => item.kind === 'assistant_text')
      .map((item) => item.text)
      .join('\n');
    expect(answer).toContain(remembered);
    // claude's own record: the question went into the same claude session as the earlier conversation.
    expect((await h.api.session(sessionId)).agentSessionId).toBe(claudeSessionId);
    const transcript = await transcriptOf(claudeSessionId);
    expect(userTexts(transcript).at(-1)).toBe(question);
    expect(userTexts(transcript)[0]).toContain(remembered);
  }

  it(
    'S15 Dispatcher 被强制结束时 claude 正在工作：重启后事件不丢，自动恢复，自动继续',
    async () => {
      const since = Date.now();
      const project = await h.project('kill-working');
      const { issue, startError } = await h.api.createIssue(project.id, {
        title: '工作中被强制结束',
        description: S15_DESCRIPTION,
        start: true,
      });
      expect(startError).toBeNull();
      const sessionId = issue.session!.id;
      const claudeSessionId = await claudeSessionIdOf(sessionId);
      await h.api.waitForItem(sessionId, 'tool_call', { match: (item) => item.name === 'Write' });

      // From here on the server hears nothing: what claude does next is on the dispatcher's disk only,
      // so the events the server gets after the restart can only have come from there.
      const isLongCommand = (use: { name: string; input: Record<string, unknown> }) =>
        use.name === 'Bash' && String(use.input.command).includes('sleep 20');
      const { storedBeforeCut, working, killedAt, recordAtKill } = await h.proxy.withBlocked(async () => {
        await h.api.waitForDevice(MAIN_DISPATCHER, false, 10_000);
        const storedBeforeCut = (await h.api.session(sessionId)).lastSeq;
        const record = await waitFor(`claude's record of session ${claudeSessionId}`, () =>
          findTranscript(claudeSessionId),
        );
        await waitFor('claude to run the long command', () => toolUses(readTranscript(record)).some(isLongCommand));
        await sleep(2000);
        const working = processesUnder(project.path).filter((p) => p.command.includes('--permission-prompt-tool'));
        expect(working).toHaveLength(1);

        const killedAt = Date.now();
        await h.dispatcher.stop('SIGKILL');
        // What claude had written down by then. The command it was running is not over.
        const recordAtKill = readTranscript(record);
        expect(existsSync(join(project.path, 'step2.txt'))).toBe(false);
        return { storedBeforeCut, working, killedAt, recordAtKill };
      });
      await h.startMainDispatcher();
      // The restarted dispatcher ended the claude the killed one left running before it said hello:
      // the session is resumed right away, and two claudes must not work in one directory.
      expect(isAlive(working[0]!.pid)).toBe(false);

      // Nobody touches anything: the server resumes the session and tells claude to go on.
      const continued = await h.api.waitForItem(sessionId, 'user_message', {
        match: (item) => item.origin === 'auto_resume',
        timeoutMs: MINUTE,
      });
      expect(continued).toMatchObject({ text: CONTINUE_PROMPT });
      const end = await h.api.waitForTurnEnd(sessionId, continued.id, 4 * MINUTE);
      expect(end.outcome).toBe('completed');

      const session = await h.api.session(sessionId);
      const timeline = await h.api.items(sessionId);
      const interruptions = timeline.filter((item) => item.kind === 'session_interrupted');
      const lost = interruptions[0]!;
      const recovered = timeline.find((item) => item.kind === 'session_started' && item.resumed);
      const fromDisk = timeline.filter((item) => item.seq !== null && item.seq > storedBeforeCut && item.id < lost?.id);
      const commandRuns = timeline.filter((item) => item.kind === 'tool_call' && item.summary.includes('sleep 20'));
      note('S15', {
        storedBeforeCut, lost, recovered, lastSeq: session.lastSeq,
        fromDisk: fromDisk.map(summarize), killToTurnEndMs: Date.now() - killedAt,
        commandRuns: commandRuns.map(summarize),
      });
      expect(interruptions).toHaveLength(1);
      expect(recovered).toBeDefined();
      expect(fromDisk.length).toBeGreaterThan(0);
      expect(new Set(timeline.map((item) => item.id)).size).toBe(timeline.length);
      const reportedCalls = new Set(timeline.filter((item) => item.kind === 'tool_call').map((item) => item.toolUseId));
      const recordedCalls = toolUses(recordAtKill);
      expect(recordedCalls.some(isLongCommand)).toBe(true);
      const missingCalls = recordedCalls.filter((use) => !reportedCalls.has(use.id));
      expect(missingCalls.filter((use) => use !== recordedCalls.at(-1))).toEqual([]);
      const shownTexts = timeline.filter((item) => item.kind === 'assistant_text').map((item) => item.text);
      const recordedTexts = assistantTexts(recordAtKill);
      expect(recordedTexts.slice(0, -1).filter((text) => !shownTexts.includes(text))).toEqual([]);

      // The timeline: the call that was running is unfinished, the session was interrupted, then
      // started again as a resume, with the server's own message.
      const interrupted = timeline.findIndex((item) => item.kind === 'session_interrupted');
      expect(interrupted).toBeGreaterThan(-1);
      expect(commandRuns[0]).toMatchObject({ state: 'unfinished' });
      expect(timeline.indexOf(commandRuns[0]!)).toBeLessThan(interrupted);
      const afterInterrupt = timeline.slice(interrupted + 1);
      expect(afterInterrupt.find((item) => item.kind === 'session_started')).toMatchObject({ resumed: true });
      expect(afterInterrupt.filter((item) => item.kind === 'user_message')).toEqual([
        expect.objectContaining({ text: CONTINUE_PROMPT, origin: 'auto_resume', delivery: 'delivered' }),
      ]);
      expect(afterInterrupt.filter((item) => item.kind === 'session_interrupted')).toEqual([]);
      expect(timeline.filter((item) => item.kind === 'request')).toEqual([]);

      // claude went on in the same claude session and finished the work.
      expect(session).toMatchObject({ status: 'running', agentSessionId: claudeSessionId });
      expect((await h.api.issue(issue.id)).status).toBe('running');
      expect(h.push.issueStatuses(issue.id, since)).not.toContain('error');
      expect(userTexts(await transcriptOf(claudeSessionId)).at(-1)).toBe(CONTINUE_PROMPT);
      for (const [file, content] of [
        ['step1.txt', 'one'],
        ['step2.txt', 'two'],
        ['step3.txt', 'three'],
      ] as const) {
        expect(readFileSync(join(project.path, file), 'utf8').trim(), file).toBe(content);
      }
    },
    8 * MINUTE,
  );

  it(
    'S14 Server 被强制结束再启动：中断期间 claude 接着工作并提问；重启后事件一条不少，提问照常回答，claude 继续',
    async () => {
      const since = Date.now();
      const project = await h.project('server-kill');
      const { issue, startError } = await h.api.createIssue(project.id, {
        title: '强制结束 Server',
        description: S14_DESCRIPTION,
        start: true,
      });
      expect(startError).toBeNull();
      const sessionId = issue.session!.id;
      const claudeSessionId = await claudeSessionIdOf(sessionId);
      const bash = await h.api.waitForItem(sessionId, 'tool_call', { match: (item) => item.name === 'Bash' });
      const storedBeforeKill = (await h.api.session(sessionId)).lastSeq;

      // The server is gone at once. The dispatcher and claude stay: claude finishes the command and
      // asks while nobody listens, the dispatcher keeps the events and tries to reconnect.
      const killedAt = Date.now();
      await killServer(h.server);
      const record = await waitFor(`claude's record of session ${claudeSessionId}`, () =>
        findTranscript(claudeSessionId),
      );
      await waitFor('claude to ask while the server is down', () =>
        toolUses(readTranscript(record)).some((use) => use.name === 'AskUserQuestion'),
      );
      await sleep(3000);
      await relaunchServer(h.run, h.server);
      const relaunchedAt = Date.now();
      // The push channel went with the old process.
      await h.push.open();
      await h.api.waitForDevice(MAIN_DISPATCHER, true, 90_000);

      // Everything that happened meanwhile arrives, in order, and the question waits as usual.
      const request = await h.api.waitForItem(sessionId, 'request', { match: (item) => item.state === 'pending' });
      expect(request.toolName).toBe('AskUserQuestion');
      expect(request.detached).toBeUndefined();
      const timeline = await h.api.items(sessionId);
      const late = timeline.filter((item) => item.seq !== null && item.seq > storedBeforeKill);
      note('S14', { storedBeforeKill, downMs: relaunchedAt - killedAt, late: late.map(summarize) });
      expect(late).toContainEqual(expect.objectContaining({ id: request.id, kind: 'request' }));
      expect(timeline.find((item) => item.id === bash.id)).toMatchObject({ kind: 'tool_call', state: 'done' });
      expect(timeline.filter((item) => item.kind === 'request')).toHaveLength(1);
      expect(timeline.filter((item) => item.kind === 'session_started')).toHaveLength(1);
      expect(await h.api.session(sessionId)).toMatchObject({ status: 'running', busy: true, agentSessionId: claudeSessionId });
      expect(timeline.filter((item) => item.kind === 'session_interrupted')).toEqual([]);
      expect(timeline[0]).toMatchObject({ kind: 'user_message', delivery: 'delivered' });

      // claude still waits in the same process: the answer goes the usual way.
      const own = ' 蓝色，偏深一点 ';
      const submission: QuestionSubmission = { answers: [{ question: 0, labels: [], custom: own }] };
      expect(await h.api.answer(sessionId, request.requestId, submission)).toMatchObject({
        state: 'answered',
        answer: submission,
      });
      const end = await h.api.waitForTurnEnd(sessionId, request.id);
      expect(end.outcome).toBe('completed');
      const after = await h.api.items(sessionId);
      const replies = after
        .filter((item) => item.id > request.id)
        .flatMap((item) => (item.kind === 'assistant_text' ? [item.text] : []));
      expect(replies.join('\n')).toContain('偏深一点');
      const nativeAnswers = toolResults(await transcriptOf(claudeSessionId)).filter((result) => result.toolUseId === request.toolUseId);
      expect(nativeAnswers).toEqual([expect.objectContaining({ isError: false, text: expect.stringContaining(own) })]);
      expect(after.some((item) => item.kind === 'user_message' && item.origin === 'question_answer')).toBe(false);
      expect(after.filter((item) => item.kind === 'tool_call' && item.name === 'AskUserQuestion')).toEqual([
        expect.objectContaining({ state: 'done' }),
      ]);
      expect(after.filter((item) => item.kind === 'user_message' && item.origin !== undefined)).toEqual([]);
      expect((await h.api.issue(issue.id)).status).toBe('running');
      expect(h.push.issueStatuses(issue.id, since)).not.toContain('error');
    },
    8 * MINUTE,
  );

  it('补充 5 Dispatcher 断线重连：会话进行中断开连接（不杀进程），重连后同步同一回合，没有丢失和重复', async () => {
    const project = await h.project('reconnect');
    const { issue } = await h.api.createIssue(project.id, {
      title: '断线重连',
      description: '用 Bash 工具运行命令 `sleep 8`，命令结束后只回复：完成',
      start: true,
    });
    const sessionId = issue.session!.id;
    const tool = await h.api.waitForItem(sessionId, 'tool_call', {
      match: (item) => item.name === 'Bash' && item.summary.includes('sleep'),
    });
    const dispatcherPid = h.dispatcher.pid;
    const relayedBefore = h.proxy.relayed;

    const cutAt = Date.now();
    h.proxy.block();
    h.proxy.cut();
    await h.api.waitForDevice(MAIN_DISPATCHER, false, 10_000);
    // The command ends and claude finishes the turn while the connection is down.
    await sleep(15_000);
    h.proxy.unblock();
    await h.api.waitForDevice(MAIN_DISPATCHER, true, 60_000);
    const backAt = Date.now();

    const end = await h.api.waitForTurnEnd(sessionId, tool.id);
    expect(end.outcome).toBe('completed');
    expect(h.dispatcher.pid).toBe(dispatcherPid);
    expect(h.dispatcher.running).toBe(true);
    expect(h.proxy.relayed).toBeGreaterThan(relayedBefore);

    const items = await h.api.items(sessionId);
    note('补充 5', { cutAt, backAt, afterCut: items.filter((item) => item.id >= tool.id).map(summarize), dropped: h.proxy.dropped });
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
    expect(items.filter((item) => item.kind === 'session_started')).toHaveLength(1);
    expect(items.filter((item) => item.kind === 'session_interrupted')).toEqual([]);
    const nativeId = await claudeSessionIdOf(sessionId);
    expect(toolResults(await transcriptOf(nativeId)).filter((result) => result.toolUseId === tool.toolUseId)).toHaveLength(1);
    expect(items.filter((item) => item.kind === 'turn_end')).toHaveLength(1);
    const toolCalls = items.filter((item) => item.kind === 'tool_call');
    expect(new Set(toolCalls.map((item) => item.toolUseId)).size).toBe(toolCalls.length);
    expect(toolCalls.find((item) => item.id === tool.id)).toMatchObject({ state: 'done' });
    expect((await h.api.issue(issue.id)).status).toBe('running');
  });

  it(
    'S12 Claude Code 未登录：目录明确报错，启动不创建会话；登录后重试保留选择和原文',
    async () => {
      const noauthDir = join(h.run.root, NOAUTH_DIR);
      mkdirSync(noauthDir, { recursive: true });
      const deviceId = 'dsp_e2e_noauth';
      let dispatcher = h.startDispatcher(deviceId);
      await h.api.waitForDevice(deviceId, true);
      const project = await h.project('noauth', deviceId);
      const description = '  这是 Vibench 端到端检查 S12。只回复一个字：好\n';
      const selection = { agent: 'claude' as const, model: 'claude-sonnet-5', effort: 'high' };
      const directory = await h.api.ok<{
        agents: { agent: string; inspection: { authenticated: boolean; error?: { code: string } } }[];
      }>('GET', '/api/devices/' + deviceId + '/agents');
      expect(directory.agents.find((entry) => entry.agent === 'claude')!.inspection.authenticated).toBe(true);
      const cachedAt = Date.now();
      await dispatcher.stop('SIGTERM');
      await h.api.waitForDevice(deviceId, false);
      dispatcher = h.startDispatcher(deviceId, { env: { CLAUDE_CONFIG_DIR: noauthDir } });
      await h.api.waitForDevice(deviceId, true);
      // Do not refresh: hello must invalidate the still-fresh authenticated cache.
      expect(Date.now() - cachedAt).toBeLessThan(60_000);
      const created = await h.api.createIssue(project.id, { title: 'S12', description, start: true, ...selection });
      expect(created.startError).toMatchObject({ code: 'agent_not_authenticated' });
      expect(created.issue).toMatchObject({ status: 'draft', session: null, sessions: [], description, ...selection });
      const retry = await h.api.startIssue(created.issue.id);
      expect(retry.startError).toMatchObject({ code: 'agent_not_authenticated' });
      expect(retry.issue.sessions).toEqual([]);
      expect(dispatcher.output()).not.toContain('claude spawned');
      expect(dispatcher.output()).not.toContain('"name":"session.start"');
      note('S12 preflight', {
        cachedDirectoryBeforeLogout: directory,
        elapsedMs: Date.now() - cachedAt,
        startError: created.startError,
        retryError: retry.startError,
      });

      // Switch only this temporary dispatcher back to the existing login; never change the user's account.
      await dispatcher.stop('SIGTERM');
      await h.api.waitForDevice(deviceId, false);
      dispatcher = h.startDispatcher(deviceId);
      await h.api.waitForDevice(deviceId, true);
      // Reconnection also invalidates the unauthenticated cache, without a manual refresh.
      const afterLogin = await h.api.startIssue(created.issue.id);
      expect(afterLogin.startError).toBeNull();
      expect(afterLogin.issue.session).toMatchObject(selection);
      const sessionId = afterLogin.issue.session!.id;
      expect((await h.api.waitForTurnEnd(sessionId)).outcome).toBe('completed');
      expect(await h.api.session(sessionId)).toMatchObject({ ...selection, observedModel: selection.model });
      const nativeId = await claudeSessionIdOf(sessionId);
      expect(textOf(userMessages(await transcriptOf(nativeId))[0]!)).toBe(description);
      await dispatcher.stop('SIGTERM');
    },
    3 * MINUTE,
  );

  it('S3 回答提问：只答一部分，有自己输入的答案；claude 收到答了的题并继续，条目变为已回答', async () => {
    const { issue, sessionId, request, questions, toolUseId } = await askThreeQuestions('s3-answer');
    const [naming, checks] = questions as [AskedQuestion, AskedQuestion, AskedQuestion];
    const own = '  两种都行，\n和文件里已有的保持一致 ';
    const alsoRun = ' 还有 "e2e", 要跑真实的 claude\n';
    const selected = [checks.options[1]!.label, checks.options[0]!.label];
    const submission: QuestionSubmission = {
      answers: [
        { question: 1, labels: selected, custom: alsoRun },
        { question: 0, labels: [], custom: own },
      ],
    };

    const answered = await h.api.answer(sessionId, request.requestId, submission);

    expect(answered).toMatchObject({ id: request.id, state: 'answered', answer: submission });
    const after = await afterAnswer(sessionId, request, toolUseId);
    note('S3 allow', { submission, received: after.received, replies: after.replies, end: after.end });
    expect(after.end.outcome).toBe('completed');
    expect(after.request).toMatchObject({ state: 'answered', answer: submission });
    expect(after.call).toMatchObject({ name: 'AskUserQuestion', state: 'done' });
    expect(after.replies.length).toBeGreaterThan(0);
    expect((await h.api.issue(issue.id)).status).toBe('running');
    // The labels in the order of the options, then what the user wrote; the third question is not mentioned.
    const several = `${checks.options[0]!.label}, ${checks.options[1]!.label}, ${alsoRun}`;
    expect(after.received).toEqual([
      {
        toolUseId,
        isError: false,
        text: `The user answered: "${naming.question}"="${own}", "${checks.question}"="${several}". Read the answers carefully — they may request clarification, changes, or that you not proceed — and follow what they actually say.`,
      },
    ]);

    const again = await h.api.request<{ error: { code: string } }>(
      'POST',
      `/api/sessions/${sessionId}/requests/${request.requestId}/answer`,
      submission,
    );
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('request_not_pending');
  });

  it('S3 回答提问时写了整体想法：claude 收到整体想法原文和各题的回答，在同一个回合里回应', async () => {
    const { issue, sessionId, request, questions, toolUseId } = await askThreeQuestions('s3-comment');
    const [naming, checks] = questions as [AskedQuestion, AskedQuestion, AskedQuestion];
    const comment = '  \n第 3 题先不定。\n不用再问我，用一句话告诉我你打算怎么命名。\n\t';
    const submission: QuestionSubmission = {
      answers: [
        { question: 0, labels: [naming.options[1]!.label] },
        { question: 1, labels: [checks.options[2]!.label, checks.options[0]!.label] },
      ],
      comment,
    };

    const answered = await h.api.answer(sessionId, request.requestId, submission);

    expect(answered).toMatchObject({ id: request.id, state: 'answered', answer: submission });
    const after = await afterAnswer(sessionId, request, toolUseId);
    note('S3 deny', { submission, received: after.received, replies: after.replies, end: after.end });
    expect(after.end.outcome).toBe('completed');
    expect(after.request).toMatchObject({ state: 'answered', answer: submission });
    // The user answered, the call did not fail.
    expect(after.call).toMatchObject({ name: 'AskUserQuestion', state: 'done' });
    expect(after.replies.length).toBeGreaterThan(0);
    // One turn: nothing ended between the question and claude's response.
    expect(after.timeline.filter((item) => item.id > request.id && item.kind === 'turn_end')).toHaveLength(1);
    expect(after.timeline.filter((item) => item.id > request.id && item.kind === 'request')).toEqual([]);
    expect((await h.api.issue(issue.id)).status).toBe('running');
    expect(after.received).toEqual([
      {
        toolUseId,
        isError: true,
        text: composeReply({
          kind: 'answers',
          agent: 'claude',
          detached: false,
          questions: listedQuestions(questions),
          answers: { ...givenAnswers(submission), comment },
        }),
      },
    ]);
  });

  it(
    'S5 plan mode 产出 plan：两条批注（一条跨两个列表项）和整体意见发给 claude，它改了 plan 再次请求；执行后规划会话结束，新会话以最大权限改代码',
    async () => {
      const project = await h.project('s5');
      const { issue, startError } = await h.api.createIssue(project.id, {
        title: 'S5',
        description: S5_DESCRIPTION,
        initialKind: 'planning', planMode: true,
        start: true,
      });
      expect(startError).toBeNull();
      const planningId = issue.session!.id;
      const isPlan = (item: ItemOf<'request'>) => item.toolName === 'ExitPlanMode' && item.state === 'pending';
      const first = await h.api.waitForItem(planningId, 'request', { match: isPlan, timeoutMs: 4 * MINUTE });
      // The request is the first version of the issue's plan, with the text claude submitted.
      const v1 = await h.api.waitForPlanVersion(issue.id, first);
      expect(v1).toMatchObject({
        version: 1,
        state: 'pending',
        sessionId: planningId,
        requestId: first.requestId,
        annotations: [],
      });
      expect((await h.api.itemVersion(issue.id, v1)).content).toBe(first.input.plan);
      const waitingV1 = await h.api.waitForIssue(issue.id, 'V1 等审阅关注', (i) => i.attention?.reason === 'plan');
      const v1Since = waitingV1.attention!.since;
      const review = annotate(String(first.input.plan));

      // The draft is kept by the server on the version, then sent.
      expect(await h.api.reviewPlan(issue.id, v1, review)).toMatchObject({ version: 1, state: 'pending', ...review });
      const revisedAt = Date.now();
      const sent = await h.api.revisePlan(issue.id, v1, review);
      expect(sent).toMatchObject({ version: 1, state: 'revised', decision: 'revise', ...review });
      // The request on the timeline only changes its state.
      const answered = await h.api.requestItem(planningId, first.requestId);
      expect(answered).toMatchObject({ state: 'answered', issueItemVersionId: v1.id });
      expect(answered).not.toHaveProperty('answer');
      expect(answered).not.toHaveProperty('review');

      const second = await h.api.waitForItem(planningId, 'request', {
        afterId: first.id,
        match: isPlan,
        timeoutMs: 4 * MINUTE,
      });
      // The revised plan is the second version of the same item.
      const v2 = await h.api.waitForPlanVersion(issue.id, second);
      expect(v2).toMatchObject({
        issueItemId: v1.issueItemId,
        version: 2,
        state: 'pending',
        requestId: second.requestId,
      });
      expect(second.issueItemVersionId).toBe(v2.id);
      const waitingV2 = await h.api.waitForIssue(
        issue.id,
        'V2 重新等待审阅',
        (i) => i.attention?.reason === 'plan' && i.attention.since > v1Since,
      );
      expect(waitingV2.attention!.since > v1Since).toBe(true);
      await waitFor('发回批注清关注推送', () =>
        h.push.messages.some(
          ({ at, data }) =>
            at >= revisedAt &&
            data.type === 'issue.updated' &&
            (data.issue as Issue).id === issue.id &&
            (data.issue as Issue).attention === null &&
            (data.issue as Issue).session?.id === planningId,
        ),
      );
      const timeline = await h.api.items(planningId);
      // The same turn: claude revised the plan and asked again without the turn ending.
      expect(timeline.filter((item) => item.id > first.id && item.id < second.id && item.kind === 'turn_end')).toEqual(
        [],
      );
      expect(first.toolUseId).toBeTruthy();
      const toolUseId = first.toolUseId!;
      // The user answered, the call did not fail.
      expect(timeline.find((item) => item.kind === 'tool_call' && item.toolUseId === toolUseId)).toMatchObject({
        name: 'ExitPlanMode',
        state: 'done',
      });
      const planClaude = await claudeSessionIdOf(planningId);
      const planRecord = await waitFor(`claude's record of session ${planClaude}`, () => findTranscript(planClaude));
      const received = toolResults(readTranscript(planRecord)).filter((result) => result.toolUseId === toolUseId);
      expect(received).toEqual([{ toolUseId, isError: true, text: revisionText(review, false) }]);
      expect(second.input.plan).not.toBe(first.input.plan);

      // Executing the second version ends the planning session and starts a new one.
      const executed = await h.api.executePlan(issue.id, v2);
      expect(executed.startError).toBeNull();
      expect(executed.version).toMatchObject({ version: 2, state: 'executed', decision: 'execute' });
      const executingId = executed.version.executionSessionId!;
      expect(await h.api.requestItem(planningId, second.requestId)).toMatchObject({ state: 'answered' });
      // Stopped, not closed: since M1 the user can go back to an earlier session and resume it.
      expect(await h.api.session(planningId)).toMatchObject({
        status: 'ended',
        endReason: 'stopped',
        canResume: true,
      });
      const view = await h.api.issue(issue.id);
      expect(view.status).toBe('running');
      expect(view.sessions.map((session) => session.id)).toEqual([planningId, executingId]);
      expect(view.session).toMatchObject({ id: executingId, planMode: false, previousSessionId: planningId });
      // The plan of the issue: one item, its first version sent back, its second executed by the new session.
      const plans = await h.api.issueItems(issue.id);
      expect(plans.map((item) => item.type)).toEqual(['plan']);
      expect(plans[0]!.versions.map((version) => [version.version, version.state, version.executionSessionId])).toEqual(
        [
          [1, 'revised', null],
          [2, 'executed', executingId],
        ],
      );
      expect((await h.api.itemVersion(issue.id, v2)).content).toBe(second.input.plan);

      const end = await h.api.waitForTurnEnd(executingId, 0, 4 * MINUTE);
      expect(end.outcome).toBe('completed');
      expect((await h.api.waitForItem(executingId, 'session_started')).permissionMode).toBe('bypassPermissions');
      // What claude received first, word for word the terminal's, pointing at the planning session's record.
      const expected = executionPrompt(String(second.input.plan), planRecord);
      const [firstMessage] = userMessages(await transcriptOf(await claudeSessionIdOf(executingId)));
      note('S5', {
        firstPlan: first.input.plan,
        review,
        received,
        secondPlan: second.input.plan,
        executionMessage: firstMessage && textOf(firstMessage),
        end,
      });
      expect(textOf(firstMessage!)).toBe(expected);
      expect(firstMessage!.permissionMode).toBe('bypassPermissions');
      // Full permissions: claude changed the code and asked for nothing.
      expect((await h.api.items(executingId)).filter((item) => item.kind === 'request')).toEqual([]);
      expect(existsSync(join(project.path, 'greet.js'))).toBe(true);
    },
    12 * MINUTE,
  );

  it(
    'S16 plan 等审阅时 Dispatcher 正常重启：plan 不作废，草稿还在，会话暂停连接；在同一版上发送批注，带着它恢复，claude 改 plan 再次请求；执行',
    async () => {
      const since = Date.now();
      const project = await h.project('s16');
      const { issue, startError } = await h.api.createIssue(project.id, {
        title: 'S16',
        description: S5_DESCRIPTION.replace('S5', 'S16'),
        initialKind: 'planning', planMode: true,
        start: true,
      });
      expect(startError).toBeNull();
      const planningId = issue.session!.id;
      const isPlan = (item: ItemOf<'request'>) => item.toolName === 'ExitPlanMode' && item.state === 'pending';
      const first = await h.api.waitForItem(planningId, 'request', { match: isPlan, timeoutMs: 4 * MINUTE });
      const planClaude = await claudeSessionIdOf(planningId);
      const v1 = await h.api.waitForPlanVersion(issue.id, first);
      expect(v1).toMatchObject({ version: 1, state: 'pending', requestId: first.requestId });
      // A draft written before the restart.
      const review = annotate(String(first.input.plan));
      expect(await h.api.reviewPlan(issue.id, v1, review)).toMatchObject({ state: 'pending', ...review });

      const exit = await h.dispatcher.stop('SIGTERM');
      expect(exit.code).toBe(0);
      await h.api.waitForDevice(MAIN_DISPATCHER, false);
      // The plan stands, with its draft.
      expect(await h.api.session(planningId)).toMatchObject({ status: 'interrupted', endReason: 'shutdown' });
      expect(await h.api.requestItem(planningId, first.requestId)).toMatchObject({ state: 'pending', detached: true });
      expect((await h.api.issueItems(issue.id))[0]!.versions).toMatchObject([
        { version: 1, state: 'pending', ...review },
      ]);

      // claude was waiting on the plan, so the server keeps the planning session paused.
      await h.startMainDispatcher();
      await sleep(3000);
      expect(await h.api.session(planningId)).toMatchObject({
        status: 'interrupted',
        paused: true,
        planMode: true,
        agentSessionId: planClaude,
      });
      expect((await itemsAfter(planningId, first.id)).map((item) => item.kind)).toEqual(['session_interrupted']);

      // The annotations are sent on the same version. They resume the session in plan mode and reach claude as a message.
      const sent = await h.api.revisePlan(issue.id, v1, review);
      expect(sent).toMatchObject({ version: 1, state: 'revised', decision: 'revise', ...review });
      const answered = await h.api.requestItem(planningId, first.requestId);
      expect(answered).toMatchObject({ state: 'answered', detached: true, issueItemVersionId: v1.id });
      expect(answered).not.toHaveProperty('answer');
      const message = await h.api.waitForItem(planningId, 'user_message', {
        afterId: first.id,
        match: (item) => item.origin === 'plan_review',
      });
      expect(message.text).toBe(revisionText(review, true));

      const second = await h.api.waitForItem(planningId, 'request', {
        afterId: first.id,
        match: isPlan,
        timeoutMs: 4 * MINUTE,
      });
      expect(second.detached).toBeUndefined();
      expect(second.input.plan).not.toBe(first.input.plan);
      const v2 = await h.api.waitForPlanVersion(issue.id, second);
      expect(v2).toMatchObject({
        issueItemId: v1.issueItemId,
        version: 2,
        state: 'pending',
        requestId: second.requestId,
      });
      // claude's own record: the message word for word, received in plan mode. Nothing was built.
      const planRecord = await waitFor(`claude's record of session ${planClaude}`, () => findTranscript(planClaude));
      const receivedMessage = userMessages(readTranscript(planRecord)).find(
        (entry) => textOf(entry) === revisionText(review, true),
      );
      expect(receivedMessage, 'the annotations in the record of claude').toBeDefined();
      expect(receivedMessage!.permissionMode).toBe('plan');
      expect(existsSync(join(project.path, 'greet.js'))).toBe(false);

      // Executing the second version ends the resumed planning session and starts a new one.
      const executed = await h.api.executePlan(issue.id, v2);
      expect(executed.startError).toBeNull();
      expect(executed.version).toMatchObject({ version: 2, state: 'executed', decision: 'execute' });
      const executingId = executed.version.executionSessionId!;
      expect(await h.api.session(planningId)).toMatchObject({ status: 'ended', endReason: 'stopped', canResume: true });
      const view = await h.api.issue(issue.id);
      expect(view.sessions.map((session) => session.id)).toEqual([planningId, executingId]);
      expect(view.session).toMatchObject({ id: executingId, planMode: false, previousSessionId: planningId });
      const [plan] = await h.api.issueItems(issue.id);
      expect(plan!.versions.map((version) => [version.version, version.state, version.executionSessionId])).toEqual([
        [1, 'revised', null],
        [2, 'executed', executingId],
      ]);

      const end = await h.api.waitForTurnEnd(executingId, 0, 4 * MINUTE);
      expect(end.outcome).toBe('completed');
      // The first message points at the record of the planning session, reported again at the resume.
      const expected = executionPrompt(String(second.input.plan), planRecord);
      const [firstMessage] = userMessages(await transcriptOf(await claudeSessionIdOf(executingId)));
      note('S16', {
        review,
        message: message.text,
        secondPlan: second.input.plan,
        executionMessage: firstMessage && textOf(firstMessage),
        end,
      });
      expect(textOf(firstMessage!)).toBe(expected);
      expect(firstMessage!.permissionMode).toBe('bypassPermissions');
      expect((await h.api.items(executingId)).filter((item) => item.kind === 'request')).toEqual([]);
      expect(existsSync(join(project.path, 'greet.js'))).toBe(true);
      expect(h.push.issueStatuses(issue.id, since)).not.toContain('error');
    },
    14 * MINUTE,
  );

  it(
    'S24 plan 等审阅超过空闲时限：Server 停掉进程，会话暂停连接（空闲超时），plan 和草稿都在；发回批注带着它以 plan mode 恢复，claude 改 plan 再次请求',
    async () => {
      const project = await h.project('s24');
      const { issue, startError } = await h.api.createIssue(project.id, {
        title: 'S24',
        description: S5_DESCRIPTION.replace('S5', 'S24'),
        initialKind: 'planning', planMode: true,
        start: true,
      });
      expect(startError).toBeNull();
      const planningId = issue.session!.id;
      const isPlan = (item: ItemOf<'request'>) => item.toolName === 'ExitPlanMode' && item.state === 'pending';
      const first = await h.api.waitForItem(planningId, 'request', { match: isPlan, timeoutMs: 4 * MINUTE });
      const planClaude = await claudeSessionIdOf(planningId);
      const v1 = await h.api.waitForPlanVersion(issue.id, first);
      const review = annotate(String(first.input.plan));
      expect(await h.api.reviewPlan(issue.id, v1, review)).toMatchObject({ state: 'pending', ...review });
      expect(processesUnder(project.path).length).toBeGreaterThan(0);

      // The time limit down to a minute. The server checks once a minute; the plan has waited since before the restart.
      await restartServer({ VIBENCH_IDLE_TIMEOUT_MINUTES: '1' });
      try {
        const released = await waitFor(
          'the server to release the planning session',
          async () => {
            const session = await h.api.session(planningId);
            return session.paused ? session : undefined;
          },
          { timeoutMs: 4 * MINUTE, everyMs: 2000 },
        );
        expect(released).toMatchObject({ status: 'interrupted', endReason: 'stopped', planMode: true, agentSessionId: planClaude });
        expect((await itemsAfter(planningId, first.id)).map((item) => item.kind)).toEqual(['session_interrupted']);
        expect((await itemsAfter(planningId, first.id))[0]).toMatchObject({ reason: 'paused', pausedBy: 'idle', idleMinutes: 1 });
        // The process is gone; the plan and its draft stand.
        await waitFor('claude to be gone', () => processesUnder(project.path).length === 0, {
          timeoutMs: 30_000,
          describe: () => describeProcesses(processesUnder(project.path)),
        });
        expect(await h.api.requestItem(planningId, first.requestId)).toMatchObject({ state: 'pending', detached: true });
        expect((await h.api.issueItems(issue.id))[0]!.versions).toMatchObject([{ version: 1, state: 'pending', ...review }]);
        expect((await h.api.issue(issue.id)).status).toBe('running');
      } finally {
        await restartServer({ VIBENCH_IDLE_TIMEOUT_MINUTES: undefined });
      }

      // The annotations resume the session in plan mode, as after a restart of the dispatcher (S16).
      const sent = await h.api.revisePlan(issue.id, v1, review);
      expect(sent).toMatchObject({ version: 1, state: 'revised', decision: 'revise', ...review });
      const message = await h.api.waitForItem(planningId, 'user_message', {
        afterId: first.id,
        match: (item) => item.origin === 'plan_review',
      });
      expect(message.text).toBe(revisionText(review, true));
      const second = await h.api.waitForItem(planningId, 'request', { afterId: first.id, match: isPlan, timeoutMs: 4 * MINUTE });
      expect(await h.api.waitForPlanVersion(issue.id, second)).toMatchObject({ version: 2, state: 'pending' });
      expect(await h.api.session(planningId)).toMatchObject({ status: 'running', agentSessionId: planClaude });
      const planRecord = await waitFor(`claude's record of session ${planClaude}`, () => findTranscript(planClaude));
      const received = userMessages(readTranscript(planRecord)).find((entry) => textOf(entry) === revisionText(review, true));
      note('S24', { released: (await itemsAfter(planningId, first.id))[0], message: message.text, permissionMode: received?.permissionMode });
      expect(received, 'the annotations in the record of claude').toBeDefined();
      expect(received!.permissionMode).toBe('plan');
      expect(existsSync(join(project.path, 'greet.js'))).toBe(false);
    },
    14 * MINUTE,
  );

  it(
    'S17 Workbench 关注：提问、搁置、回答、回合结束、确认通过、重开和原会话继续',
    async () => {
      const { issue, sessionId, request, questions } = await askThreeQuestions('s17-workbench');
      const nativeId = await claudeSessionIdOf(sessionId);
      const waiting = await h.api.waitForIssue(issue.id, '等待提问关注', (i) => i.attention?.reason === 'question');
      expect(waiting.session).toMatchObject({ planMode: false, busy: true, waitingForUser: 'question' });
      const cards = async () =>
        (
          await h.api.ok<{ cards: { issue: Issue; glance: { question?: { first: string; count: number } } }[] }>(
            'GET',
            '/api/workbench',
          )
        ).cards;
      const card = (await cards()).find((c) => c.issue.id === issue.id)!;
      expect(card.glance.question).toEqual({ first: questions[0]!.question, count: 3 });
      expect(card.issue.attention).toEqual(waiting.attention);
      // Waiting for a tool result is still an active turn; reject without changing the request.
      expect(await h.api.request('POST', `/api/issues/${issue.id}/accept`, {})).toMatchObject({
        status: 409,
        body: { error: { code: 'issue_busy' } },
      });
      expect(await h.api.requestItem(sessionId, request.requestId)).toMatchObject({ state: 'pending' });
      const shelved = await h.api.ok<{ issue: Issue }>('POST', `/api/issues/${issue.id}/shelve`);
      expect(shelved.issue).toMatchObject({
        status: 'running',
        categoryId: waiting.categoryId,
        attention: null,
        shelf: { reason: 'question' },
      });
      const submission: QuestionSubmission = {
        answers: questions.map((q, question) => ({ question, labels: [q.options[0]!.label] })),
      };
      const sentAt = Date.now();
      expect(await h.api.answer(sessionId, request.requestId, submission)).toMatchObject({
        state: 'answered',
        answer: submission,
      });
      expect((await h.api.waitForTurnEnd(sessionId, request.id)).outcome).toBe('completed');
      const stopped = await h.api.waitForIssue(
        issue.id,
        '回合结束关注',
        (i) => i.attention?.reason === 'turn_end' && !i.session?.busy,
      );
      expect(stopped.shelf).toBeNull();
      await waitFor('回答后推送清除关注与搁置', () =>
        h.push.messages.some(
          ({ at, data }) =>
            at >= sentAt &&
            data.type === 'issue.updated' &&
            (data.issue as Issue).id === issue.id &&
            (data.issue as Issue).attention === null &&
            (data.issue as Issue).shelf === null,
        ),
      );
      type Activity = {
        kind: string;
        attention: { since: string; until: string | null; outcome: string | null } | null;
        subject?: { state?: string };
      };
      const activities = async () =>
        (await h.api.ok<{ activities: Activity[] }>('GET', `/api/issues/${issue.id}/activities`)).activities;
      expect((await activities()).find((a) => a.kind === 'question')).toMatchObject({
        attention: { outcome: 'shelved' },
        subject: { state: 'answered' },
      });
      const lastId = await h.api.lastItemId(sessionId);
      const accepted = await h.api.ok<{ issue: Issue }>('POST', `/api/issues/${issue.id}/accept`, {});
      expect(accepted.issue).toMatchObject({
        status: 'done',
        attention: null,
        shelf: null,
        session: { status: 'ended', canResume: false },
      });
      expect(accepted.issue.endedAt).toBeTruthy();
      const categories = await h.api.ok<{ categories: { id: string; type: string }[] }>(
        'GET',
        `/api/projects/${issue.projectId}/categories`,
      );
      expect(categories.categories.find((c) => c.id === accepted.issue.categoryId)?.type).toBe('done');
      expect((await cards()).find((c) => c.issue.id === issue.id)?.issue.status).toBe('done');
      expect(await h.api.request('POST', `/api/sessions/${sessionId}/resume`, {})).toMatchObject({
        status: 409,
        body: { error: { code: 'issue_ended' } },
      });
      const reopened = await h.api.ok<{ issue: Issue }>('POST', `/api/issues/${issue.id}/reopen`);
      expect(reopened.issue).toMatchObject({
        status: 'running',
        endedAt: null,
        attention: { reason: 'reopened' },
        session: { canResume: true },
      });
      const text = '  继续原来的对话，复述刚才函数命名的答案。不要提问、不要写 plan。\n';
      const resumed = await h.api.resume(sessionId, text);
      expect(resumed.startError).toBeNull();
      expect(resumed.issue.attention).toBeNull();
      expect((await h.api.waitForTurnEnd(sessionId, lastId)).outcome).toBe('completed');
      expect(await claudeSessionIdOf(sessionId)).toBe(nativeId);
      expect(userTexts(await transcriptOf(nativeId))).toContain(text);
      const finalActivities = await activities();
      expect(finalActivities.map((a) => a.kind)).toEqual(
        expect.arrayContaining(['question', 'agent_reply', 'shelved', 'accepted', 'reopened', 'session_started']),
      );
      expect(finalActivities.find((a) => a.kind === 'accepted')).toBeDefined();
      note('S17 Workbench 关注', {
        waiting,
        stopped,
        accepted: accepted.issue,
        reopened: reopened.issue,
        finalActivities,
        nativeId,
      });
    },
    6 * MINUTE,
  );

  it(
    'S18 新建会话与旧会话：主会话在工作时要确认打断；新会话收到的第一条消息与用户写的逐字相同，系统说明里有会话说明；旧会话的进程不在时带着消息恢复，主会话照常工作',
    async () => {
      const since = Date.now();
      const project = await h.project('s18');
      const { issue, startError } = await h.api.createIssue(project.id, {
        title: 'S18',
        description: S18_DESCRIPTION,
        start: true,
      });
      expect(startError).toBeNull();
      const firstId = issue.session!.id;
      expect(issue.session).toMatchObject({
        name: 'default',
        title: 'S18',
        source: 'start',
        previousSessionId: null,
      });
      expect(issue.session!.sessionNote).toBe(sessionNote(project, issue, { name: 'default', title: 'S18' }, [], h.cli));
      const firstTool = await h.api.waitForItem(firstId, 'tool_call', {
        match: (item) => item.name === 'Bash' && item.summary.includes('sleep'),
      });
      const firstClaude = await claudeSessionIdOf(firstId);
      // The record its agent reported, which the next session's note points to, is the file claude writes.
      const firstRecord = await recordOf(firstId);
      const written = await waitFor(`claude's record of session ${firstClaude}`, () => findTranscript(firstClaude));
      expect(realpathSync(firstRecord)).toBe(realpathSync(written));

      // The main session is at work: adding a session needs the user to confirm the interrupt. Nothing is made.
      const added = { name: S18_NAME, goal: S18_TITLE, templateId: 'blank', prompt: S18_PROMPT };
      await expect(h.api.createSession(issue.id, added)).rejects.toMatchObject({
        status: 409,
        body: { error: { code: 'issue_busy' } },
      });
      expect((await h.api.issue(issue.id)).sessions.map((session) => session.id)).toEqual([firstId]);
      expect((await h.api.items(firstId)).find((item) => item.id === firstTool.id)).toMatchObject({ state: 'running' });

      // Confirmed: the main session is stopped and the new one takes over, starting with what the user wrote.
      const created = await h.api.createSession(issue.id, { ...added, interrupt: true });
      expect(created.startError).toBeNull();
      const addedId = created.issue.session!.id;
      expect(created.issue.sessions.map((session) => session.id)).toEqual([firstId, addedId]);
      expect(created.issue).toMatchObject({ status: 'running', attention: null });
      expect(created.issue.session).toMatchObject({
        name: S18_NAME,
        title: null,
        goal: S18_TITLE,
        source: 'manual',
        previousSessionId: firstId,
        planMode: false,
      });
      // Its note: the issue, which session it is, and the earlier one with its record.
      const addedNote = sessionNote(project, issue, { name: S18_NAME, title: S18_TITLE }, [
        { name: 'default', title: 'S18', transcript: firstRecord },
      ], h.cli);
      expect(created.issue.session!.sessionNote).toBe(addedNote);
      const stopped = await h.api.waitForSession(firstId, 'stopped', (session) => session.status === 'ended');
      expect(stopped).toMatchObject({ endReason: 'stopped', busy: false, canResume: true });
      expect((await h.api.items(firstId)).find((item) => item.id === firstTool.id)).toMatchObject({
        state: 'unfinished',
      });

      const addedEnd = await h.api.waitForTurnEnd(addedId);
      expect(addedEnd.outcome).toBe('completed');
      // This first turn deliberately uses no tools: it gets attention without a Reporter.
      const firstIdle = await h.api.waitForIssue(
        issue.id,
        'the tool-free main turn idle with turn_end attention',
        current => current.session?.busy === false && current.attention?.reason === 'turn_end',
      );
      expect(firstIdle.session).toMatchObject({ id: addedId, turns: 1, report: null });
      const reportDb = new DatabaseSync(join(h.run.root, 'server.sqlite'), { readOnly: true });
      const firstReporterSessions = reportDb.prepare("select id from sessions where issueId = ? and source = 'report'").all(issue.id);
      reportDb.close();
      expect(firstReporterSessions).toEqual([]);
      const addedTimeline = await h.api.items(addedId);
      expect(addedTimeline.filter(item => item.kind === 'tool_call')).toEqual([]);
      // On the timeline: the user's own words, not marked as the server's.
      const [shown] = addedTimeline.filter((item): item is ItemOf<'user_message'> => item.kind === 'user_message');
      expect(shown).toMatchObject({ text: S18_PROMPT, delivery: 'delivered' });
      expect(shown!.origin).toBeUndefined();
      // claude's own record: a claude session of its own, the first message word for word.
      const addedClaude = await claudeSessionIdOf(addedId);
      expect(addedClaude).not.toBe(firstClaude);
      const [received] = userMessages(await transcriptOf(addedClaude));
      expect(received && textOf(received)).toBe(S18_PROMPT);
      expect(received!.permissionMode).toBe('bypassPermissions');
      // claude knows what only the session note says: the note reached its system instructions.
      const reply = addedTimeline
        .filter((item) => item.kind === 'assistant_text')
        .map((item) => item.text)
        .join('\n');
      expect(reply).toContain(issue.id);
      expect(reply).toMatch(/INDEX\s*[=:：]\s*[`*]*2(?!\d)/);
      expect(reply).toContain(firstRecord);

      // The new session is the main one. It is set to work ...
      const mainMark = await h.api.lastItemId(addedId);
      await h.api.sendMessage(addedId, S18_MAIN_WORK);
      const mainTool = await h.api.waitForItem(addedId, 'tool_call', {
        afterId: mainMark,
        match: (item) => item.name === 'Bash' && item.summary.includes('sleep'),
      });

      // The first message brings the stopped session back while the current main session keeps working.
      const firstMark = await h.api.lastItemId(firstId);
      await expect(h.api.sendMessage(firstId, S18_OLD_QUESTION)).rejects.toMatchObject({
        status: 409,
        body: { error: { code: 'session_not_running' } },
      });
      await expect(h.api.resume(firstId)).rejects.toMatchObject({
        status: 409,
        body: { error: { code: 'session_not_resumable' } },
      });
      expect(await h.api.lastItemId(firstId)).toBe(firstMark);
      const resumed = await h.api.resume(firstId, S18_OLD_QUESTION);
      expect(resumed.startError).toBeNull();
      expect(resumed.issue).toMatchObject({ status: 'running', session: { id: addedId } });
      expect((await h.api.items(addedId)).find((item) => item.id === mainTool.id)).toMatchObject({ state: 'running' });
      const oldEnd = await h.api.waitForTurnEnd(firstId, firstMark);
      expect(oldEnd.outcome).toBe('completed');
      const mainWhileOld = (await h.api.items(addedId)).find((item) => item.id === mainTool.id);
      const oldTurn = await itemsAfter(firstId, firstMark);
      expect(oldTurn.find((item) => item.kind === 'session_started')).toMatchObject({ resumed: true });
      expect(oldTurn.find((item) => item.kind === 'user_message')).toMatchObject({
        text: S18_OLD_QUESTION,
        delivery: 'delivered',
      });
      const oldReply = oldTurn
        .filter((item) => item.kind === 'assistant_text')
        .map((item) => item.text)
        .join('\n');
      // The same claude session, which remembers what it was told before it was stopped.
      expect(oldReply).toContain('5813');
      expect((await h.api.session(firstId)).agentSessionId).toBe(firstClaude);

      // Its process is there now: a message goes to it directly, without another start.
      const aliveMark = await h.api.lastItemId(firstId);
      await sendAndCheckDelivery(firstId, S18_OLD_AGAIN);
      expect((await h.api.waitForTurnEnd(firstId, aliveMark)).outcome).toBe('completed');
      expect((await itemsAfter(firstId, aliveMark)).filter((item) => item.kind === 'session_started')).toEqual([]);
      expect(userTexts(await transcriptOf(firstClaude))).toEqual(
        expect.arrayContaining([S18_DESCRIPTION, S18_OLD_QUESTION, S18_OLD_AGAIN]),
      );

      // The main session went on through all of it: its command ran to the end, its turn ended on its own.
      const mainEnd = await h.api.waitForTurnEnd(addedId, mainMark);
      expect(mainEnd.outcome).toBe('completed');
      // This turn did use Bash, so its Reporter must complete successfully.
      const secondReport = await h.api.waitForSession(addedId, 'main session tool-turn report',
        session => session.report?.turnItemId === mainEnd.id && session.report.status !== 'reporting');
      expect(secondReport.report).toMatchObject({ status: 'reported', error: null });
      const mainTurn = await itemsAfter(addedId, mainMark);
      expect(mainTurn.find((item) => item.id === mainTool.id)).toMatchObject({ state: 'done' });
      expect(mainTurn.filter((item) => item.kind === 'interrupt' || item.kind === 'session_started')).toEqual([]);
      expect((await h.api.items(addedId)).filter((item) => item.kind === 'session_started')).toHaveLength(1);
      const settled = await h.api.waitForIssue(
        issue.id,
        'the main session idle, the issue asking for attention',
        (current) => current.session?.busy === false && current.attention?.reason === 'turn_end',
      );
      expect(settled.session).toMatchObject({ id: addedId, turns: 2 });
      expect(h.push.issueStatuses(issue.id, since)).not.toContain('error');

      // Attention follows the main session only: the earlier session's replies are in the history without it.
      type Activity = { kind: string; sessionId: string | null; attention: unknown };
      const activities = (await h.api.ok<{ activities: Activity[] }>('GET', `/api/issues/${issue.id}/activities`))
        .activities;
      const replies = (sessionId: string) =>
        activities.filter((activity) => activity.kind === 'agent_reply' && activity.sessionId === sessionId);
      expect(replies(firstId).map((activity) => activity.attention)).toEqual([null, null]);
      expect(replies(addedId)).toHaveLength(2);
      expect(replies(addedId).filter((activity) => activity.attention === null)).toEqual([]);

      // check-transcripts tells the new session apart by its source and finds nothing wrong.
      const report = await checkTranscripts(h.api, { agent: 'claude', claudeDirs: [DEFAULT_CLAUDE_DIR], runRoot: h.run.root, title: 'S18' });
      note('S18', {
        firstIdle,
        firstReporterSessions,
        secondReport: secondReport.report,
        firstRecord,
        sessionNote: addedNote,
        reply,
        oldReply,
        mainWhileOld: mainWhileOld && summarize(mainWhileOld),
        activities,
        checkTranscripts: report.lines,
      });
      expect(report.lines.join('\n')).toContain(`会话 ${addedId}：新建会话 ${S18_NAME}（接替 ${firstId}）`);
      expect(
        report.lines.filter((line) => line.startsWith('FAIL')),
        report.lines.join('\n'),
      ).toEqual([]);
    },
    8 * MINUTE,
  );

  reporterScenarios(() => h);

  it('S23 附件：启动前写到设备上；第一条消息里占位符换成路径、图片作为 image 块，未引用的列在末尾，对不上的 ![[foo]] 原样；claude 不读文件说出图里的词，按路径读到日志；vibench issue 列出附件', async () => {
    const since = Date.now();
    const project = await h.project('s23');
    const word = FRUITS[Math.floor(Math.random() * FRUITS.length)]!;
    const image = textPng(word);
    const token = randomUUID();
    const log = `INFO started\nERROR ${token} at checkout\n`;
    const shot = await h.api.uploadAttachment(image, 'shot.png', 'image/png', {
      width: image.readUInt32BE(16),
      height: image.readUInt32BE(20),
    });
    const server = await h.api.uploadAttachment(Buffer.from(log), 'server.log', 'text/plain');
    const spare = await h.api.uploadAttachment(Buffer.from('spare\n'), 'spare.txt', 'text/plain');
    expect([shot.mime, server.mime, spare.mime]).toEqual(['image/png', 'text/plain', 'text/plain']);
    const description = [
      '![[shot.png]] 这张图里写着一个英文单词。不要用任何工具读这张图片的文件。',
      '日志在 ![[server.log]]，用 Read 工具读它。![[foo]] 不是附件，不用管。',
      '不要读别的文件，不要运行命令。回复两行：第一行只写图里的单词，第二行只写日志里 ERROR 后面的那串 id。',
    ].join('\n');
    const { issue, startError } = await h.api.createIssue(project.id, {
      title: 'S23',
      description,
      attachments: [shot.id, server.id, spare.id],
      start: true,
    });
    expect(startError).toBeNull();
    expect(issue.attachments.map((attachment) => attachment.name)).toEqual(['shot.png', 'server.log', 'spare.txt']);
    const sessionId = issue.session!.id;
    const end = await h.api.waitForTurnEnd(sessionId, 0, 3 * MINUTE);
    expect(end.outcome).toBe('completed');

    // Copies on the device, where the run's dispatcher keeps attachments, byte for byte.
    const [shotPath, logPath, sparePath] = issue.attachments.map((attachment) =>
      join(h.run.root, 'vibench-home', 'attachments', issue.id, attachment.id, attachment.name),
    );
    expect(readFileSync(shotPath!)).toEqual(image);
    expect(readFileSync(logPath!, 'utf8')).toBe(log);
    expect(readFileSync(sparePath!, 'utf8')).toBe('spare\n');

    // The first message: the placeholders become paths, the image numbered, the one not referred to at
    // the end, after the server's sentence; all of it as @vibench/prompts composes it from the copies.
    const replaced = [
      `[Image #1: ${shotPath}] 这张图里写着一个英文单词。不要用任何工具读这张图片的文件。`,
      `日志在 [File: ${logPath}]，用 Read 工具读它。![[foo]] 不是附件，不用管。`,
      '不要读别的文件，不要运行命令。回复两行：第一行只写图里的单词，第二行只写日志里 ERROR 后面的那串 id。',
    ].join('\n');
    const copies = [shotPath!, logPath!, sparePath!];
    const sent = composeLaunch({
      message: {
        kind: 'initial',
        initialKind: 'default',
        planMode: false,
        designSkills: false,
        facts: {
          issue: { id: issue.id, number: issue.number, title: issue.title, description, extraRequirements: null },
          planVersion: null,
          main: null,
          projectPath: null,
          lastVerificationReport: null,
          reworkNumber: 1,
        },
        attachments: issue.attachments.map((attachment, index) => ({
          itemId: attachment.id,
          name: attachment.name,
          mime: attachment.mime,
          size: attachment.size,
          path: copies[index]!,
          native: attachment.mime === 'image/png',
        })),
      },
    }).text;
    expect(sent.startsWith(replaced)).toBe(true);
    expect(sent.endsWith(`[File: ${sparePath}]`)).toBe(true);
    const timeline = await h.api.items(sessionId);
    const first = timeline.find((item) => item.kind === 'user_message');
    expect(first).toMatchObject({ text: sent });
    expect(first?.origin).toBeUndefined();
    expect(await h.api.preview(issue.id)).toBe(description);

    // What claude got: the image as an image block, the text as the timeline shows it.
    const claudeSessionId = await claudeSessionIdOf(sessionId);
    const transcript = await transcriptOf(claudeSessionId);
    const [received] = userMessages(transcript);
    expect(imagesOf(received!)).toBe(1);
    expect(textOf(received!)).toBe(sent);
    // It saw the word without opening the image, and read the log at its path.
    const uses = toolUses(transcript);
    expect(uses.filter((use) => JSON.stringify(use.input).includes(shotPath!))).toEqual([]);
    expect(uses.some((use) => JSON.stringify(use.input).includes(logPath!))).toBe(true);
    const reply = assistantTexts(transcript).join('\n');
    expect(reply.toUpperCase()).toContain(word);
    expect(reply).toContain(token);

    // The issue as the session's command line shows it: its attachments and their paths here.
    const issueCommand = await runCliAsync(h.run, h.cli, ['issue'], sessionVariables(h.server.url, h.server.secret, sessionId));
    expect(issueCommand.code, issueCommand.stderr).toBe(0);
    const shown = issueCommand.stdout;
    expect(shown).toContain(`- shot.png (image/png, ${image.length} bytes): ${shotPath}`);
    expect(shown).toContain(`- server.log (text/plain, ${Buffer.byteLength(log)} bytes): ${logPath}`);
    expect(shown).toContain(`- spare.txt (text/plain, 6 bytes): ${sparePath}`);

    const check = await checkTranscripts(h.api, { agent: 'claude', claudeDirs: [DEFAULT_CLAUDE_DIR], runRoot: h.run.root, title: 'S23' });
    expect(check.lines.filter((line) => line.startsWith('FAIL')), check.lines.join('\n')).toEqual([]);
    note('S23', { ms: Date.now() - since, word, sent, reply, uses: uses.map((use) => use.name), shown });
  }, 5 * MINUTE);

  it('补充 4 密钥错误：Dispatcher 报错退出，不反复重连', async () => {
    // A relay of its own, to count how often it connects.
    const counter = await TcpProxy.start(h.server.port);
    const deviceId = 'dsp_e2e_badkey';
    const dispatcher = h.startDispatcher(deviceId, { serverUrl: counter.url, token: `wrong-${h.server.secret}` });
    const exit = await Promise.race([dispatcher.exited, sleep(15_000).then(() => undefined)]);
    await sleep(3000);
    note('补充 4', { exit, connections: counter.relayed, stderr: dispatcher.output().split('\n').slice(-3) });
    expect(exit, 'the dispatcher should exit by itself').toBeDefined();
    expect(exit!.code).not.toBe(0);
    expect(dispatcher.output()).toMatch(/rejected the token/);
    expect(counter.relayed).toBe(1);
    expect(await h.api.device(deviceId)).toBeUndefined();
    await counter.close();
  });

  it('清理：停掉自己启动的 Server、Dispatcher 和 claude 之后没有留下进程', async () => {
    const cleanup = await h.teardown();
    note('清理', { killedAfterStop: describeProcesses(cleanup.killed) });
    if (cleanup.killed.length > 0) {
      console.warn(`killed after everything was stopped:\n${describeProcesses(cleanup.killed).join('\n')}`);
    }
    expect(describeProcesses(cleanup.remaining)).toEqual([]);
  });
});
