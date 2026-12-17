// Compare the selected Agent’s native records with the HTTP timeline and with the texts @vibench/prompts composes.
// Other Agent sessions are listed as skipped; their reported planning path still supplies cross-Agent execution.
import { productionHome } from '@vibench/home';
import { join } from 'node:path';
import { findCodexTranscript, readCodexTranscript } from './codex-transcript.ts';
import { productionCliPattern, runRecords, toolCommands } from './production-cli.ts';
import { checkCodexQuestion, codexPlanRevision } from './codex-transcript-check.ts';
import type { Api } from './api.ts';
import { composeReply } from '@vibench/prompts';
import { givenAnswers, listedQuestions } from './answers.ts';
import { executionPrompt } from './plan-review.ts';
import {
  type ToolResult,
  type TranscriptEntry,
  assistantTexts,
  findTranscript,
  readTranscript,
  toolResults,
  userMessages,
  userInputs,
} from './transcript.ts';
import type {
  AskedQuestion,
  Issue,
  IssueItemVersion,
  Item,
  ItemOf,
  PlanReview,
  QuestionSubmission,
  SessionRecord,
  Session,
} from './types.ts';

export interface CheckOptions {
  agent: 'claude' | 'codex';
  /** The running stack's isolated CODEX_HOME, never the user's default home. */
  codexHome?: string | undefined;
  /** claude configuration directories whose projects/ may hold the records. */
  claudeDirs: string[];
  /** Only the issues with this title. */
  title?: string;
  /** What the first message of every fresh selected session must be, instead of the server's preview. */
  expected?: string;
  /**
   * The run directory (a stack's root): with --agent claude, every claude record of sessions below it is
   * also checked for the production command line (KI-94). Without it that check is left out.
   */
  runRoot?: string;
  /** The production Vibench home; productionHome() when absent. For tests. */
  productionHome?: string;
}

export interface CheckReport {
  lines: string[];
  checks: number;
  failures: number;
}

/** One start of claude in a server session: a fresh one, or a resume of an earlier claude session. */
interface Start {
  claudeSessionId: string;
  kind: '开始' | '恢复' | '从头开始' | '清空后';
  resumed: boolean;
}

export async function checkTranscripts(api: Api, options: CheckOptions): Promise<CheckReport> {
  const report: CheckReport = { lines: [], checks: 0, failures: 0 };
  const issues = await allIssues(api);
  const chosen = options.title === undefined ? issues : issues.filter((issue) => issue.title === options.title);
  if (chosen.length === 0 && options.title !== undefined) {
    const titles = issues.map((issue) => JSON.stringify(issue.title)).join('、') || '（没有 Issue）';
    throw new Error(`没有标题为 ${JSON.stringify(options.title)} 的 Issue。现有的：${titles}`);
  }
  let selected = 0;
  for (const issue of chosen) {
    selected += sessionsOf(issue).filter(session => (session.agent ?? 'claude') === options.agent).length;
    try {
      await checkIssue(api, issue, options, report);
    } catch (error) {
      report.checks += 1;
      report.failures += 1;
      report.lines.push(`FAIL 无法核对 ${issue.title}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (selected === 0) {
    report.checks += 1;
    report.failures += 1;
    report.lines.push(`FAIL 选定范围内没有 ${options.agent} 会话可核对`);
  }
  if (options.agent === 'claude' && options.runRoot !== undefined)
    checkProductionCli(options.runRoot, options.claudeDirs, options.productionHome ?? productionHome(), report);
  report.lines.push(
    '',
    report.failures === 0 ? `全部通过（${report.checks} 项）` : `${report.failures} 项不通过（共 ${report.checks} 项）`,
  );
  return report;
}

type Say = (...lines: string[]) => void;
type Check = (ok: boolean, what: string, details?: string[]) => void;

/**
 * KI-94: no command in the run's claude records (whatever the issue filter: Reporter, side agents and
 * sub-agents included) names the production command line. The claude of a stack has the user's HOME,
 * so ~/.vibench/bin/vibench is the real one there, and it upgrades itself to the version under test.
 */
function checkProductionCli(runRoot: string, claudeDirs: string[], production: string, report: CheckReport): void {
  const pattern = productionCliPattern(production);
  const records = runRecords(runRoot, claudeDirs);
  const commands = records.flatMap((record) => toolCommands(readTranscript(record)).map((call) => ({ ...call, record })));
  const uses = commands.filter((call) => pattern.test(call.command));
  report.checks += 1;
  if (uses.length > 0) report.failures += 1;
  report.lines.push(
    '',
    '== 正式的命令行（KI-94）',
    `   本次运行的 claude 记录 ${records.length} 份（Issue 的会话、Reporter、Side Agent 和子 Agent，不受 --issue 限制），工具调用里的命令 ${commands.length} 条`,
    `${uses.length === 0 ? 'OK  ' : 'FAIL'} 没有一条命令用正式的命令行 ${join(production, 'bin', 'vibench')}（含 ~、$HOME 的写法）`,
    ...uses.map((call) => `       ${call.record} 的 ${call.tool}：${clip(call.command, 300)}`),
  );
}

async function checkIssue(api: Api, issue: Issue, options: CheckOptions, report: CheckReport): Promise<void> {
  const say: Say = (...lines) => report.lines.push(...lines);
  const check: Check = (ok, what, details = []) => {
    report.checks += 1;
    if (!ok) report.failures += 1;
    say(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
    if (!ok) for (const line of details) say(`       ${line}`);
  };

  say('', `== ${issue.title}（${issue.id}，Issue 状态 ${issue.status}）`);
  const sessions = sessionsOf(issue);
  if (sessions.length === 0) {
    say('   没有启动过');
    return;
  }
  const versions = (await api.issueItems(issue.id))
    .filter((item) => item.type === 'plan')
    .flatMap((item) => item.versions);
  if (versions.length > 0) {
    say(`   plan 的版本：${versions.map((version) => `V${version.version} ${VERSION_STATE[version.state]}`).join('、')}`);
  }
  for (const session of sessions) {
    if ((session.agent ?? 'claude') !== options.agent) {
      say(`   ---- 会话 ${session.id}：跳过（${session.agent ?? 'claude'}，用 --agent ${session.agent ?? 'claude'} 核对）`);
      continue;
    }
    await checkSession(api, issue, session, sessions, versions, options, say, check);
  }
}

async function checkSession(
  api: Api,
  issue: Issue,
  session: Session,
  sessions: Session[],
  versions: IssueItemVersion[],
  options: CheckOptions,
  say: Say,
  check: Check,
): Promise<void> {
  const sessionId = session.id;
  if (session.source === 'report') {
    say(`   ---- 会话 ${sessionId}：跳过 Reporter（Server 的整理提示词，不是用户输入）`);
    return;
  }
  if (session.source === SIDE_SOURCE) return sayListedSide(sessionId, say, check);
  const agent = options.agent;
  const items = await api.items(sessionId);
  const record = await api.sessionRecord(sessionId);
  const starts = record ? startsOf(record, items) : [];
  const messages = items.filter((item) => item.kind === 'user_message');
  check(starts.length > 0, `会话 ${sessionId} 有原生启动记录`);
  starts.forEach((start, i) => {
    if (start.resumed) check(start.claudeSessionId === starts[i - 1]?.claudeSessionId, `${agent} 恢复沿用同一原生会话 ID`);
  });
  const unresolved = messages.filter(m => m.delivery === 'pending' || m.delivery === 'unknown');
  if (unresolved.length) check(false, '时间线上的消息送达情况未确定', unresolved.map(m => JSON.stringify([m.text, m.delivery])));
  for (const message of messages.filter(m => m.origin === 'auto_resume'))
    check(message.text === composeReply({ kind: 'continue' }), '自动恢复消息与 Continue. 逐字相同');
  // What a session starts with follows from why it was made (its source), not from its place in the list.
  // A session of a source not known here is not guessed at: its first message is not compared.
  const source: string | undefined = session.source;
  const known = (SOURCES as readonly (string | undefined)[]).includes(source);
  // A merge or rebase session starts with its prompt the server rendered and kept as its first message. Its
  // preview cannot be asked for again afterwards: the template may have changed and the previous session moved on.
  const merge = source === 'merge';
  const rebase = source === 'rebase';
  // Manual check templates have the same source as automatic follow-ups, but no origin.
  // HTTP exposes no independent link to the report that launched a follow-up: a missing origin
  // cannot be distinguished from manual input here. Still compare every first message verbatim.
  const manualCheck = (source === 'verification' || source === 'review') && messages[0]?.origin === undefined;
  const accepting = source === 'verification' && !manualCheck;
  const reviewing = source === 'review' && !manualCheck;
  // Which origin marks the prompt the server rendered and kept as the first message, for the sessions that have one.
  const rendered = merge ? 'merge' : rebase ? 'rebase' : accepting ? 'verification' : reviewing ? 'review' : undefined;
  // A session the user added starts with what the user wrote, kept as its first message.
  const added = source === 'manual' || manualCheck;
  // The session that executes a plan starts with the plan and the record of the session that submitted
  // the version, which need not be the session before it: once that session was deleted the execution
  // follows the main session, and the plan goes without a record.
  const executed = source === 'execute' ? executedVersion(versions, sessionId) : undefined;
  const planning = executed?.sessionId ? sessions.find((held) => held.id === executed.sessionId) : undefined;
  const executeWith = executed && (await executePrompt(api, executed));
  // An issue with attachments starts with its description, each placeholder replaced by the file's path
  // on the device: the timeline's first message is what was sent, the preview shows the placeholders.
  const attached = !rendered && !added && !executed && options.expected === undefined && (issue.attachments ?? []).length > 0;
  const expected = rendered
    ? messages.find((m) => m.origin === rendered)?.text
    : added || attached
      ? messages[0]?.text
      : executed && executeWith
        ? executeWith.template === undefined
          ? messages.find((m) => m.origin === 'execute')?.text
          : executionPrompt(
              (await api.itemVersion(issue.id, executed)).content,
              planning && (await planningRecord(api, planning, options)),
              { issue: { id: issue.id, number: issue.number, title: issue.title }, template: executeWith.template },
            )
        : (options.expected ?? (await api.preview(issue.id)));
  const expectedName = merge
    ? '合并提示词（时间线上 origin: merge 的第一条消息）'
    : rebase
      ? 'rebase 提示词（时间线上 origin: rebase 的第一条消息）'
    : reviewing
      ? 'Code Review提示词（时间线上 origin: review 的第一条消息）'
      : accepting
        ? '验证提示词（时间线上 origin: verification 的第一条消息）'
        : added
          ? '用户新建会话时写的第一条消息（时间线上的第一条消息）'
          : attached
            ? '时间线上的第一条消息（附件的占位符已换成路径）'
          : executeWith
            ? executeWith.name
            : options.expected === undefined
              ? ' Server 的预览'
              : '给定的文本';

  if (!known) {
    say(`   ---- 会话 ${sessionId}`);
    check(false, `会话 ${sessionId} 的来源是 check-transcripts 认识的（${SOURCES.join('、')}）`, [
      `来源：${JSON.stringify(source ?? null)}`,
    ]);
  } else if (merge) {
    say(`   ---- 会话 ${sessionId}：合并（接替 ${session.previousSessionId}）`);
    check(messages[0]?.origin === 'merge', `合并会话 ${sessionId} 的第一条消息标着 origin: merge`, [
      `第一条消息：${JSON.stringify(messages[0] && { text: messages[0].text, origin: messages[0].origin })}`,
    ]);
  } else if (rebase) {
    say(`   ---- 会话 ${sessionId}：rebase（接替 ${session.previousSessionId}）`);
    check(messages[0]?.origin === 'rebase', `rebase 会话 ${sessionId} 的第一条消息标着 origin: rebase`, [
      `第一条消息：${JSON.stringify(messages[0] && { text: messages[0].text, origin: messages[0].origin })}`,
    ]);
  } else if (reviewing) {
    say(`   ---- 会话 ${sessionId}：Code Review（接替 ${session.previousSessionId}）`);
    check(messages[0]?.origin === 'review', `Code Review会话 ${sessionId} 的第一条消息标着 origin: review`, [
      `第一条消息：${JSON.stringify(messages[0])}`,
    ]);
  } else if (accepting) {
    say(`   ---- 会话 ${sessionId}：验证（接替 ${session.previousSessionId}）`);
    check(messages[0]?.origin === 'verification', `验证会话 ${sessionId} 的第一条消息标着 origin: verification`, [
      `第一条消息：${JSON.stringify(messages[0] && { text: messages[0].text, origin: messages[0].origin })}`,
    ]);
  } else if (added) {
    say(`   ---- 会话 ${sessionId}：新建会话 ${session.name}（接替 ${session.previousSessionId}）`);
    check(messages[0] !== undefined && messages[0].origin === undefined, `新建会话 ${sessionId} 的第一条消息是用户写的，不带 origin`, [
      `第一条消息：${JSON.stringify(messages[0] && { text: messages[0].text, origin: messages[0].origin })}`,
    ]);
  } else if (source === 'execute') {
    const which = executed ? `V${executed.version}，${executed.requestId}` : '没找到是哪一版';
    say(`   ---- 会话 ${sessionId}：执行 ${session.previousSessionId} 的 plan（${which}）`);
    if (executeWith) say(`   ${executeWith.line}`);
    check(executed !== undefined, `会话 ${sessionId} 执行的那一版 plan 在 Issue 的 plan 里`, [
      `没有哪一版已执行并且 executionSessionId 是 ${sessionId}`,
    ]);
  } else {
    say(`   ---- 会话 ${sessionId}`);
  }
  if (attached) {
    const left = issue.attachments.filter((attachment) => messages[0]?.text.includes(`![[${attachment.name}]]`));
    check(left.length === 0, `会话 ${sessionId} 第一条消息里附件的占位符都换成了路径`, [
      `没有换的：${left.map((attachment) => `![[${attachment.name}]]`).join('、')}`,
    ]);
  }
  say(
    `   ${agent} 会话：${starts.map((start) => `${start.claudeSessionId}（${start.kind}）`).join(' → ') || '（没有）'}`,
  );
  say(`   时间线上的用户消息：${JSON.stringify(messages.map((m) => [m.text, m.delivery]))}`);

  const received: string[] = [];
  const results: ToolResult[] = [];
  for (const claudeSessionId of new Set(starts.map((start) => start.claudeSessionId))) {
    const path = agent === 'codex' ? findCodexTranscript(claudeSessionId, options.codexHome) : options.claudeDirs.map((dir) => findTranscript(claudeSessionId, dir)).find(Boolean);
    check(path !== undefined, `找到 ${agent} 会话 ${claudeSessionId} 的记录`, [
      `记录目录：${agent === 'codex' ? options.codexHome + '/sessions' : options.claudeDirs.join('、')}；ID：${claudeSessionId}`,
    ]);
    if (!path) continue;
    const entries = agent === 'claude' ? readTranscript(path) : [];
    const codex = agent === 'codex' ? readCodexTranscript(path) : undefined;
    if (codex) {
      check(codex.threadId === claudeSessionId, `codex 原生 session_meta 与 thread ID ${claudeSessionId} 相同`);
      check(codex.texts.length > 0, 'codex 原生记录有可识别的用户输入');
    }
    const inputs = codex ? [] : userInputs(entries);
    const native = codex?.texts ?? inputs.map((input) => input.text);
    const commands = codex ? [] : native.flatMap((text) => commandOf(text) ?? []);
    const texts = codex ? native : native.map((text) => commandOf(text) ?? text);
    say(`   ${claudeSessionId} 的记录：${path}`);
    say(`   ${claudeSessionId} 收到的用户消息：${JSON.stringify(native)}`);
    const midTurn = inputs.filter((input) => input.midTurn).map((input) => input.text);
    if (midTurn.length > 0) say(`   ${claudeSessionId} 里回合中途收到的（queued_command，经 system reminder 交给模型）：${JSON.stringify(midTurn)}`);
    if (commands.length > 0) say(`   ${claudeSessionId} 里的 slash command（由 command-name、command-args 还原）：${JSON.stringify(commands)}`);
    say(`   ${claudeSessionId} 的回答：${JSON.stringify(codex?.answers ?? answers(entries))}`);
    received.push(...texts);
    results.push(...(codex?.results ?? toolResults(entries)));

    // The record after /clear begins with the command.
    const kind = starts.find((start) => start.claudeSessionId === claudeSessionId)?.kind;
    if (known && (kind === '开始' || kind === '从头开始')) {
      check(texts[0] === expected, `${agent} 会话 ${claudeSessionId} 收到的第一条消息与${expectedName}逐字相同`, [
        `${expectedName.trim()}：${JSON.stringify(expected)}`,
        `${agent} 收到：${JSON.stringify(texts[0])}`,
      ]);
      if (executed) {
        const mode = codex ? codex.executionMode : userMessages(entries)[0]?.permissionMode;
        check(codex ? mode === true : mode === 'bypassPermissions', `${agent} 会话 ${claudeSessionId} 以最大权限执行 plan`, [
          `记录里第一条用户消息的权限模式是 ${JSON.stringify(mode)}`,
        ]);
      }
    }
  }

  const delivered = messages.filter((m) => m.delivery === 'delivered').map((m) => m.text);
  const missing = delivered.filter((text) => count(received, text) < count(delivered, text));
  check(missing.length === 0, `时间线上显示已送达的消息，${agent} 都原样收到了`, [
    `${agent} 的记录里没有：${JSON.stringify([...new Set(missing)])}`,
  ]);
  const failed = messages.filter((m) => m.delivery === 'failed').map((m) => m.text);
  if (failed.length > 0) {
    const arrived = failed.filter((text) => count(received, text) > count(delivered, text));
    check(arrived.length === 0, `时间线上显示未送达的消息，${agent} 确实没有收到`, [
      `${agent} 的记录里有：${JSON.stringify([...new Set(arrived)])}`,
    ]);
  }

  const resultOf = (request: ItemOf<'request'>) => results.find((held) => held.toolUseId === request.toolUseId);
  for (const request of items.filter(isQuestion)) {
    if (agent === 'codex') {
      checkCodexQuestion(request, resultOf(request), passedOn(items, request), received, check);
    } else if (answeredByMessage(request)) {
      sayLeftBehind(resultOf(request), say);
      checkDetachedQuestion(request, passedOn(items, request), received, say, check);
    }
    else checkQuestion(request, resultOf(request), say, check);
  }
  for (const request of items.filter(isPlan)) {
    const version = versions.find((held) => held.id === request.issueItemVersionId);
    if (!version) {
      sayWithoutVersion(request, say, check);
      continue;
    }
    const name = `plan V${version.version}`;
    const { content } = await api.itemVersion(issue.id, version);
    say(
      `   ${name}（${request.requestId}，${VERSION_STATE[version.state]}）：${String(version.filePath)}，${countLines(content)} 行`,
    );
    const submittedPlan = request.request?.native === false ? request.request.plan?.plan : request.input.plan;
    check(content === submittedPlan, `${name}：存下的全文与 ${agent} 提交的逐字相同`, [
      `存下的：${JSON.stringify(content)}`,
      `请求的 plan：${JSON.stringify(submittedPlan)}`,
    ]);
    // Sent back after the restart: the annotations went to claude as a message, not as the result of the call.
    if (agent === 'codex' && version.state === 'revised') {
      const message = passedOn(items, request);
      check(message !== undefined && received.includes(message), `codex 收到了对 ${name} 的批注（作为一条消息）`);
      const expected = codexPlanRevision(request, reviewOf(version));
      check(message === expected, `${name}：消息与模板逐字相同`, [`模板：${JSON.stringify(expected)}`, `实际：${JSON.stringify(message)}`]);
    } else if (version.state === 'revised' && request.request?.native === false) {
      checkReporterPlan(version, passedOn(items, request), received, say, check);
    } else if (version.state === 'revised' && request.detached === true) {
      sayLeftBehind(resultOf(request), say);
      checkDetachedPlan(version, passedOn(items, request), received, say, check);
    } else checkPlan(version, resultOf(request), say, check);
  }
}

/**
 * A side agent's session among the issue's sessions. The server keeps them out of issue.sessions
 * (kb/docs/server-api.md "Side Agent 的会话"): they are its own tools, started with its own prompt,
 * never with anything a user wrote. One that is listed is a broken rule; nothing of it is compared.
 */
function sayListedSide(sessionId: string, say: Say, check: Check): void {
  say(`   ---- 会话 ${sessionId}：Side Agent 找总结的会话`);
  check(false, `会话 ${sessionId} 是 Side Agent 找总结的会话（source: summary），不该出现在 Issue 的会话列表里`, [
    'Server 不把 Side Agent 的会话列进 issue.sessions，它的消息是 Server 的提示词，不核对',
  ]);
}

/**
 * A question claude no longer waited for when the user answered it: its process had gone away with
 * a restart of the dispatcher. The answer went to claude as a message of the server's making.
 */
function answeredByMessage(request: ItemOf<'request'>): boolean {
  return request.detached === true && request.state === 'answered' && request.answer !== undefined;
}

/** A request to leave plan mode that is not a version: nobody could read its plan, or the version it points to is missing. */
function sayWithoutVersion(request: ItemOf<'request'>, say: Say, check: Check): void {
  const id = request.requestId;
  if (request.issueItemVersionId === null) {
    say(`   ExitPlanMode 请求 ${id}（时间线上显示：${QUESTION_STATE[request.state] ?? request.state}）：读不出 plan，没有版本`);
    return;
  }
  check(false, `请求 ${id} 指向的版本 ${request.issueItemVersionId} 在 Issue 的 plan 里`);
}

/** What the user wrote on a version: for one that was sent back, what went to claude. */
function reviewOf(version: IssueItemVersion): PlanReview {
  return version.comment === undefined
    ? { annotations: version.annotations }
    : { annotations: version.annotations, comment: version.comment };
}

/** What the record holds for the call of a detached request: written by the ending process or by Claude Code at the resume, not an answer. */
function sayLeftBehind(result: ToolResult | undefined, say: Say): void {
  if (result) say(`   那次调用在 claude 的记录里的结果（进程结束或恢复时留下的，不是回答）：${JSON.stringify(result.text)}`);
}

/** The delivered answer, using its request ID or the interval before the next same-kind request. */
function passedOn(items: Item[], request: ItemOf<'request'>): string | undefined {
  const origin = isPlan(request) ? 'plan_review' : 'question_answer';
  const candidates = items.filter((item): item is ItemOf<'user_message'> =>
    item.id > request.id && item.kind === 'user_message' && item.origin === origin && item.delivery === 'delivered');
  const linked = candidates.filter(item => item.answerRequestId === request.requestId);
  if (linked.length > 1) throw new Error(`请求 ${request.requestId} 有多条已送达的回答，无法确定`);
  if (linked.length === 1) return linked[0]!.text;
  const next = items.find(item => item.id > request.id && (isPlan(request) ? isPlan(item) : isQuestion(item)));
  const unlinked = candidates.filter(item => item.answerRequestId === undefined && (next === undefined || item.id < next.id));
  if (unlinked.length > 1) throw new Error(`请求 ${request.requestId} 有多条未关联的回答，无法确定`);
  return unlinked[0]?.text;
}

/**
 * A question answered after the restart: the message is the one @vibench/prompts composes, the
 * server's sentence, then every question with what the user chose and wrote, the written parts
 * exactly as written, the ones without an answer marked.
 */
function checkDetachedQuestion(
  question: ItemOf<'request'>,
  message: string | undefined,
  received: string[],
  say: Say,
  check: Check,
): void {
  const id = question.requestId;
  const answer = question.answer as QuestionSubmission;
  say(`   提问 ${id}（时间线上显示：已回答）。claude 已不在等这次提问（Dispatcher 重启过），回答作为一条消息发出`);
  say(`   提交的内容：${JSON.stringify(answer)}`);
  say(`   发给 claude 的消息：${JSON.stringify(message)}`);
  const arrived = message !== undefined && received.includes(message);
  check(arrived, `claude 收到了对提问 ${id} 的回答（作为一条消息）`, [
    message === undefined ? '时间线上没有 Server 代发的这条消息' : 'claude 的记录里没有这条消息',
  ]);
  if (message === undefined) return;

  const written = [...answer.answers.flatMap((given) => (given.custom === undefined ? [] : [given.custom]))];
  if (answer.comment !== undefined) written.push(answer.comment);
  const changed = written.filter((text) => !message.includes(text));
  if (written.length > 0) {
    check(changed.length === 0, `提问 ${id}：自己输入的答案和整体想法在 claude 收到的消息里，逐字相同`, [
      `消息里没有：${JSON.stringify(changed)}`,
    ]);
  }
  const labels = answer.answers.flatMap((given) => given.labels);
  const absent = labels.filter((label) => !message.includes(label) && !message.includes(JSON.stringify(label)));
  if (labels.length > 0) {
    check(absent.length === 0, `提问 ${id}：点选的选项都在 claude 收到的消息里`, [
      `消息里没有：${JSON.stringify(absent)}`,
    ]);
  }
  const expected = composeReply({ kind: 'answers', agent: 'claude', detached: true, questions: askedOf(question), answers: givenAnswers(answer) });
  check(message === expected, `提问 ${id}：消息与入口拼出的逐字相同（Server 的说明、每道题和回答，没答的题标着没有回答）`, [
    `入口拼出的：${JSON.stringify(expected)}`,
    `发出的：${JSON.stringify(message)}`,
  ]);
}

/** A version the Reporter handed in, sent back: no call waits for it, the message is what a rejection holds. */
function checkReporterPlan(
  version: IssueItemVersion,
  message: string | undefined,
  received: string[],
  say: Say,
  check: Check,
): void {
  const name = `plan V${version.version}`;
  const review = reviewOf(version);
  say('   这一版由 Reporter 交上，批注作为一条消息发出');
  say(`   发给 claude 的批注和整体意见：${JSON.stringify({ annotations: review.annotations, comment: review.comment })}`);
  say(`   发给 claude 的消息：${JSON.stringify(message)}`);
  check(message !== undefined && received.includes(message), `claude 收到了对 ${name} 的批注（作为一条消息）`, [
    message === undefined ? '时间线上没有 Server 代发的这条消息' : 'claude 的记录里没有这条消息',
  ]);
  if (message === undefined) return;
  const expected = composeReply({ kind: 'revision', agent: 'claude', native: false, detached: false, review });
  check(message === expected, `${name}：消息与模板逐字相同（整体意见、按位置排的引用和评论）`, [
    `模板：${JSON.stringify(expected)}`,
    `发出的：${JSON.stringify(message)}`,
  ]);
}

/** A version sent back after the restart: the message is the server's sentence, a blank line, and what a rejection holds. */
function checkDetachedPlan(
  version: IssueItemVersion,
  message: string | undefined,
  received: string[],
  say: Say,
  check: Check,
): void {
  const name = `plan V${version.version}`;
  const review = reviewOf(version);
  say('   claude 已不在等这一版 plan（Dispatcher 重启过），批注作为一条消息发出');
  say(`   发给 claude 的批注和整体意见：${JSON.stringify({ annotations: review.annotations, comment: review.comment })}`);
  say(`   发给 claude 的消息：${JSON.stringify(message)}`);
  const arrived = message !== undefined && received.includes(message);
  check(arrived, `claude 收到了对 ${name} 的批注（作为一条消息）`, [
    message === undefined ? '时间线上没有 Server 代发的这条消息' : 'claude 的记录里没有这条消息',
  ]);
  if (message === undefined) return;
  const expected = composeReply({ kind: 'revision', agent: 'claude', native: true, detached: true, review });
  check(message === expected, `${name}：消息与模板逐字相同（Server 的说明、空行、整体意见、按位置排的引用和评论）`, [
    `模板：${JSON.stringify(expected)}`,
    `发出的：${JSON.stringify(message)}`,
  ]);
}

/** The execute prompt a version was executed with, as far as the account's prompts tell. */
interface ExecutePrompt {
  /** What the first message is composed from; undefined when that cannot be known. */
  template: string | undefined;
  /** What the first message is compared with, as the report names it. */
  name: string;
  /** The line of the report that says which prompt it is. */
  line: string;
}

/**
 * The server renders the account's execute prompt when it makes the executing session and keeps the
 * text, not the template (KI-113). The prompt listed now is the one it rendered unless it was saved
 * after the version was executed (a queued execution starts later still): then the first message is
 * only compared with the one the server kept. Going back to the default after the execution cannot be
 * told from never having changed it: the prompt has no updatedAt then.
 */
async function executePrompt(api: Api, version: IssueItemVersion): Promise<ExecutePrompt> {
  const prompt = (await api.prompts()).find((held) => held.key === 'execute');
  if (!prompt) throw new Error('GET /api/prompts 没有列出执行提示词（execute）');
  if (!prompt.customized)
    return { template: prompt.content, name: '终端执行 plan 时的第一条消息（plan 全文和规划会话的记录）', line: '执行模板：默认' };
  if (version.decidedAt !== null && prompt.updatedAt !== null && Date.parse(prompt.updatedAt) <= Date.parse(version.decidedAt))
    return { template: prompt.content, name: '用账号的执行模板拼出的第一条消息（plan 全文和规划会话的记录）', line: `执行模板：账号自己的（${prompt.updatedAt} 保存）` };
  return {
    template: undefined,
    name: '存下的执行提示词（时间线上 origin: execute 的第一条消息）',
    line: `执行模板在这一版执行（${version.decidedAt}）之后改过（${prompt.updatedAt}），不能重建，按存下的首条消息核对`,
  };
}

/** The version of the plan that sessionId was started to carry out. */
function executedVersion(versions: IssueItemVersion[], sessionId: string): IssueItemVersion | undefined {
  return versions.find((version) => version.decision === 'execute' && version.executionSessionId === sessionId);
}

function isPlan(item: Item): item is ItemOf<'request'> {
  return item.kind === 'request' && (item.request?.kind === 'plan' || item.toolName === 'ExitPlanMode');
}

/**
 * A version of a plan. Sent back with annotations: claude received a rejection, and its text is
 * exactly the template of kb/docs/server-api.md ("审阅 plan"). Executed: the next session is
 * checked against the first message of an executed plan. Any other version is only listed.
 */
function checkPlan(version: IssueItemVersion, result: ToolResult | undefined, say: Say, check: Check): void {
  const name = `plan V${version.version}`;
  if (result) {
    say(`   claude 收到的工具结果（${result.isError ? '出错的，即驳回' : '正常的'}）：${JSON.stringify(result.text)}`);
  }
  if (version.state === 'executed') {
    say(`   已执行，执行会话是 ${String(version.executionSessionId)}`);
    return;
  }
  if (version.state !== 'revised') return;
  const review = reviewOf(version);
  say(`   发给 claude 的批注和整体意见：${JSON.stringify({ annotations: review.annotations, comment: review.comment })}`);
  check(result !== undefined, `claude 收到了对 ${name} 的批注`, ['claude 的记录里没有这次请求的工具结果']);
  if (!result) return;
  check(result.isError, `${name}：claude 收到的是驳回`);
  const expected = composeReply({ kind: 'revision', agent: 'claude', native: true, detached: false, review });
  check(result.text === expected, `${name}：claude 收到的驳回理由与模板逐字相同（整体意见、按位置排的引用和评论）`, [
    `模板：${JSON.stringify(expected)}`,
    `claude 收到：${JSON.stringify(result.text)}`,
  ]);
}

/** The sources of kb/docs/server-api.md ("name、title、source 与回合数") whose first message is known. */
const SOURCES = ['start', 'execute', 'merge', 'rebase', 'manual', 'verification', 'review'] as const;
/** A side agent's session: the server's own tool, which is never one of the issue's sessions. */
const SIDE_SOURCE = 'summary';
const VERSION_STATE = {
  pending: '等你审阅',
  revised: '已发回',
  executed: '已执行',
  cancelled: '已作废',
  closed: '已回答，内容没有保存下来',
};
const QUESTION_STATE = { pending: '等待中', answered: '已回答', cancelled: '已作废' };

function isQuestion(item: Item): item is ItemOf<'request'> {
  return item.kind === 'request' && (item.request?.kind === 'question' || item.toolName === 'AskUserQuestion');
}

/**
 * An answered question: what claude received for it must hold what the user chose and wrote,
 * the written parts exactly as written. Without a comment the question was allowed and claude
 * sees only the answered questions, in Claude Code's own words; with one it was turned down with
 * the reason @vibench/prompts composes, which lists every question.
 */
function checkQuestion(question: ItemOf<'request'>, result: ToolResult | undefined, say: Say, check: Check): void {
  const id = question.requestId;
  const cancelledByUser = question.state === 'cancelled' && 'closedReason' in question && question.closedReason === 'user';
  say(`   提问 ${id}（时间线上显示：${cancelledByUser ? '已取消' : QUESTION_STATE[question.state] ?? question.state}）`);
  if (result) {
    say(`   claude 收到的工具结果（${result.isError ? '出错的，即驳回' : '正常的，即同意'}）：${JSON.stringify(result.text)}`);
  }
  if (question.state !== 'answered' || !question.answer) {
    if (!result) say('   claude 还没有收到这次提问的结果');
    return;
  }
  const answer = question.answer as QuestionSubmission;
  say(`   提交的内容：${JSON.stringify(answer)}`);
  check(result !== undefined, `claude 收到了对提问 ${id} 的回答`, ['claude 的记录里没有这次提问的工具结果']);
  if (!result) return;

  const written = [...answer.answers.flatMap((given) => (given.custom === undefined ? [] : [given.custom]))];
  if (answer.comment !== undefined) written.push(answer.comment);
  const changed = written.filter((text) => !result.text.includes(text));
  if (written.length > 0) {
    check(changed.length === 0, `提问 ${id}：自己输入的答案和整体想法在 claude 收到的内容里，逐字相同`, [
      `claude 收到的内容里没有：${JSON.stringify(changed)}`,
    ]);
  }

  const labels = answer.answers.flatMap((given) => given.labels);
  // A label holding `, ` or `"` reaches claude as a JSON string, the way the terminal writes it.
  const absent = labels.filter((label) => !result.text.includes(label) && !result.text.includes(JSON.stringify(label)));
  if (labels.length > 0) {
    check(absent.length === 0, `提问 ${id}：点选的选项都在 claude 收到的内容里`, [
      `claude 收到的内容里没有：${JSON.stringify(absent)}`,
    ]);
  }

  const open = unanswered(question, answer);
  if (answer.comment === undefined) {
    check(!result.isError, `提问 ${id}：没写整体想法，claude 收到的是同意，不是驳回`);
    const shown = open.filter((text) => result.text.includes(`"${text}"=`));
    if (open.length > 0) {
      check(shown.length === 0, `提问 ${id}：没答的题不在 claude 收到的内容里`, [
        `claude 收到的内容里有：${JSON.stringify(shown)}`,
      ]);
    }
    return;
  }
  check(result.isError, `提问 ${id}：写了整体想法，claude 收到的是驳回`);
  const expected = composeReply({
    kind: 'answers',
    agent: 'claude',
    detached: false,
    questions: askedOf(question),
    answers: { ...givenAnswers(answer), comment: answer.comment },
  });
  check(result.text === expected, `提问 ${id}：驳回理由与入口拼出的逐字相同（整体想法、每道题和回答，没答的题标着没有回答）`, [
    `入口拼出的：${JSON.stringify(expected)}`,
    `claude 收到：${JSON.stringify(result.text)}`,
  ]);
}

/** The questions claude asked, as the package lists them. */
function askedOf(question: ItemOf<'request'>) {
  return listedQuestions(Array.isArray(question.input.questions) ? (question.input.questions as AskedQuestion[]) : []);
}

/** The texts of the questions the answer leaves out. */
function unanswered(question: ItemOf<'request'>, answer: QuestionSubmission): string[] {
  const asked = Array.isArray(question.input.questions) ? (question.input.questions as AskedQuestion[]) : [];
  const given = new Set(answer.answers.map((held) => String(held.question)));
  return asked.filter((_, index) => !given.has(String(index))).map((held) => held.question);
}

async function allIssues(api: Api): Promise<Issue[]> {
  const issues: Issue[] = [];
  for (const project of await api.projects()) issues.push(...(await api.issuesOf(project.id)));
  return issues.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Pair timeline starts with the device's business notifications, in run order. */
function startsOf(record: SessionRecord, items: Item[]): Start[] {
  const starts: Start[] = [];
  const changes = items.filter((item) => item.kind === 'session_started' || item.kind === 'context_cleared');
  if (changes.filter((item) => item.kind === 'session_started').length !== record.starts.length)
    throw new Error('会话的启动条目与设备启动通知数不同');
  let run = 0;
  for (const [index, item] of changes.entries()) {
    const previous = starts.at(-1)?.claudeSessionId;
    if (item.kind === 'context_cleared') {
      const next = changes[index + 1];
      const id = next === undefined ? record.agentSessionId : next.kind === 'session_started' && next.resumed ? record.starts[run] ?? record.agentSessionId : null;
      if (!id || id === previous) throw new Error('不能确定清空后的原生会话 ID');
      starts.push({ claudeSessionId: id, kind: '清空后', resumed: false });
      continue;
    }
    const id = record.starts[run++] ?? (index === changes.length - 1 ? record.agentSessionId : previous);
    if (!id) throw new Error('缺少启动的原生会话 ID');
    starts.push({ claudeSessionId: id, kind: item.resumed ? '恢复' : previous === undefined ? '开始' : '从头开始', resumed: item.resumed });
  }
  if (starts.length > 0 && starts.at(-1)?.claudeSessionId !== record.agentSessionId)
    throw new Error('最后的原生会话 ID 与会话副本不同');
  return starts;
}

/** claude's texts; the ones Claude Code wrote itself rather than the model are marked. */
function answers(entries: TranscriptEntry[]): string[] {
  return entries
    .filter((entry) => entry.type === 'assistant' && !entry.isSidechain)
    .flatMap((entry) => {
      const [text] = assistantTexts([entry]);
      if (text === undefined) return [];
      const synthetic = entry.message?.model === '<synthetic>';
      return [`${synthetic ? '（Claude Code 自己写的，不是模型的回答）' : ''}${clip(text, 200)}`];
    });
}

/** Lines of a text; the line break at its end does not start another. */
function countLines(text: string): number {
  if (text === '') return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

/**
 * A slash command the user sent (/compact 保留 X) is run by Claude Code itself and recorded as tags, not
 * as the text: the name, the message (the name again) and the args, which Claude Code trimmed. Put back
 * as "/name args" so it is compared word for word like any text. Only a text that is these three tags
 * and nothing else is taken. Built-in commands put command-name first; skills put command-message
 * first (Claude Code 2.1.311, ctx-e2e-fix and rpt-accept session reports).
 */
const COMMAND =
  /^<command-name>\/([^\s<]+)<\/command-name>\n *<command-message>\1<\/command-message>\n *<command-args>([\s\S]*)<\/command-args>$/;

const SKILL_COMMAND =
  /^<command-message>([^\s<]+)<\/command-message>\n *<command-name>\/\1<\/command-name>\n *<command-args>([\s\S]*)<\/command-args>$/;

function commandOf(text: string): string | undefined {
  const match = COMMAND.exec(text) ?? SKILL_COMMAND.exec(text);
  if (!match) return undefined;
  const [, name, args] = match;
  return args === '' ? `/${name}` : `/${name} ${args}`;
}

function count(texts: string[], text: string): number {
  return texts.filter((candidate) => candidate === text).length;
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

function sessionsOf(issue: Issue): Session[] {
  return issue.sessions ?? (issue.session ? [issue.session] : []);
}

/** The product uses the last reported path, even when the source Agent is skipped. */
async function planningRecord(api: Api, session: Session, options: CheckOptions): Promise<string | undefined> {
  const record = await api.sessionRecord(session.id);
  if (record?.transcriptPath) return record.transcriptPath;
  if (record && (session.agent ?? 'claude') === 'claude')
    return options.claudeDirs.map((dir) => findTranscript(record.agentSessionId, dir)).find(Boolean);
  return undefined;
}
