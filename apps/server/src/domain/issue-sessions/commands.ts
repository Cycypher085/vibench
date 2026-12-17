import { issueChanged } from '../issues/changes.ts';
import type { PermissionDecision, SendMessageResult, StartResult, UserMessageItem } from '@vibench/http';
import type { ProtocolError } from '@vibench/protocol';
import { composeReply } from '@vibench/prompts';
import { asReplicaSessions, type RequestReply, RequestDeliveryUnresolved, SessionsError, type SessionsProxy } from '@vibench/sessions';
import { eq } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Db, Tx } from '../../db/client.ts';
import { issueItemVersions } from '../../db/schema.ts';
import { AppError, commandFailed, invalidRequest } from '../../errors.ts';
import type { DispatcherGateway } from '../../gateway/gateway.ts';
import type { Logger } from '../../logger.ts';
import type { AdapterRegistry } from '../../agents/registry.ts';
import type { Interaction, RequestView } from '../../agents/interface.ts';
import { pointAt, markActivityFailed, recordActivity } from './activities.ts';
import { runOf, setRunStatus } from './runs.ts';
import type { AgentDirectory } from '../agent-directory.ts';
import { resolveSelection } from '../agent-selection.ts';
import { assertClaudeAllowed } from '../claude-guard.ts';
import { type VersionAddress, updateVersion, versionView } from './issue-items.ts';
import { reclaim } from './main-branch.ts';
import { checkReview, type Review } from './plan-review.ts';
import { type Submission, answersById } from '../question-answer.ts';
import {
  type RequestRow,
  findSessionOfIssue,
  requireSession,
  requireUserSession,
  sessionCompacting,
  sessionView,
} from '../queries.ts';
import type { Reporter } from './reporter.ts';
import {
  notPending,
  requirePendingPermission,
  requirePendingQuestion,
  requirePendingVersion,
  requireRequest,
  writtenOn,
} from './requests.ts';
import { type IssueReader, type IssueItemVersionView, type ItemView, type SessionView, canResume, isAlive } from '../views.ts';
import type { WorktreeService } from './worktrees.ts';
import { type FactRow, OFFLINE, requireCurrent, requireOpen, requireWritable, readOnly } from './guards.ts';
import type { InFlight } from './in-flight.ts';
import { asRead, getItem, getRequest, isClosed } from './items.ts';
import { interruptAnswer, startOutcome, outboxMark, requestClosedSeen } from './launch.ts';
import { type Timers, settleWithin } from './wait.ts';

// The commands to one of an Issue's sessions on the device engine (issue-on-sessions.md 6BC「commands.ts」): send,
// interrupt, answer, decide, send a plan back, compact, release, continue after the usage limit, resume. Each checks
// what the old SessionService checks at its entrance, in its order, plus the two of 6BC: a read-only session
// (session_read_only) and, for what becomes an input, a compaction under way (session_compacting). Then one
// transaction writes the command (and what the business records with it), and the result is waited for the command
// time limit at most (I17's table): what is not there by then comes as a push.

export interface CommandContext {
  issueView: IssueReader;
  db: Db;
  gateway: DispatcherGateway;
  now: () => Date;
  logger: Logger;
  api: SessionsProxy;
  worktrees: WorktreeService;
  reporter: Reporter;
  agents: AdapterRegistry;
  /** The device's Agents, asked before a process starts again (resume), as the old way did. */
  directory: AgentDirectory;
  commandTimeoutMs: number;
  timers?: Timers;
  inFlight: InFlight;
  withIssueCommand<T>(issueId: string, work: () => Promise<T>): Promise<T>;
  /** A command of the user's to the issue, or its end, is under way (manual release is refused meanwhile, C-4). */
  issueBusy(issueId: string): boolean;
  publish(events: WebEvent[]): void;
  /** The issue's attachments onto the device before a process starts there; not waited for if it fails (the old launch). */
  deliverAttachments(deviceId: string, issueId: string): Promise<void>;
}

/** The answer to a request that waits: as the process takes it (native), and as a message when it holds it no more. */
type Reply = Omit<RequestReply, 'inputId'>;

export class IssueSessionCommands {
  private readonly c: CommandContext;

  constructor(context: CommandContext) {
    this.c = context;
  }

  // ---- input ----

  /** The user's message to a session whose process is there (the old sendMessage). */
  sendMessage(sessionId: string, text: string): Promise<SendMessageResult> {
    return this.c.withIssueCommand(requireUserSession(this.c.db, sessionId).issueId, async () => {
      await this.afterRelease(sessionId);
      const session = this.requireAlive(sessionId);
      // Not to a process whose directory is gone: it would go on there (KI-118).
      this.c.worktrees.requireUsable(session.issueId, session.cwd);
      this.requireNotCompacting(session);
      this.c.inFlight.requireNoAnswerIn(sessionId);
      this.c.reporter.cancel(sessionId);
      let activityId = '';
      const inputId = this.write((tx, timestamp, events) => {
        events.push(...reclaim(tx, requireSession(tx, sessionId), timestamp));
        const id = this.c.api.send(tx, sessionId, text);
        const recorded = userMessage(tx, session, text, timestamp);
        activityId = recorded.id;
        events.push(...recorded.webEvents);
        return id;
      });
      const outcome = await this.wait(sessionId, () => this.inputOutcome(sessionId, inputId));
      // The activity points at the message once the device has it: its delivery is that item's from now on.
      if (outcome?.ok)
        this.write((tx, timestamp, events) => void events.push(...pointAt(tx, activityId, outcome.item.id, timestamp)));
      if (!outcome) return { item: null, pending: true, inputId, session: this.view(sessionId) };
      if (!outcome.ok) throw refusal(outcome.error);
      return { item: outcome.item as UserMessageItem, inputId };
    });
  }

  /**
   * Continues a session whose process is gone with the user's words (the old resume): the input brings it back, its
   * Agent session resumed when it has one (the package's claim). Without words there is nothing to bring it back with.
   */
  resume(sessionId: string, text: string | undefined): Promise<StartResult> {
    return this.c.withIssueCommand(requireUserSession(this.c.db, sessionId).issueId, async () => {
      await this.afterRelease(sessionId);
      const session = requireOpen(this.c.db, sessionId);
      requireWritable(session);
      assertClaudeAllowed(this.c.db, session.deviceId, session.agent);
      if (!canResume(session))
        throw new AppError(
          409,
          'session_not_resumable',
          '只有已中断或已结束、并且 claude 报告过会话 ID 的会话可以恢复',
        );
      if (text === undefined) throw new AppError(409, 'session_not_resumable', '发一条消息，会话就会接着做');
      this.c.worktrees.requireUsable(session.issueId, session.cwd);
      const unready = await this.beforeRestart(session);
      if (unready) return { issue: this.c.issueView(this.c.db, session.issueId), startError: unready };
      this.requireNotCompacting(session);
      this.c.inFlight.requireNoAnswerIn(sessionId);
      // The process starts again: the old way put the issue's attachments on the device before every session.start.
      await this.c.deliverAttachments(session.deviceId, session.issueId);
      this.c.reporter.cancel(sessionId);
      const mark = outboxMark(this.c.db);
      const inputId = this.write((tx, timestamp, events) => {
        const id = this.c.api.send(tx, sessionId, text);
        events.push(...resumedByUser(tx, session, text, timestamp));
        return id;
      });
      const outcome = await this.wait(sessionId, () => startOutcome(this.c.db, this.c.api, sessionId, mark, inputId));
      const startError = outcome && !outcome.ok ? outcome.error : null;
      // A directory that is gone: one look says it is missing, as after a start that failed (KI-118).
      if (startError && this.c.worktrees.has(session.issueId)) void this.c.worktrees.queueObserve(session.issueId);
      return { issue: this.c.issueView(this.c.db, session.issueId), startError };
    });
  }

  /**
   * Before a process starts again with the session's own settings: the device is there, and asked whether that Agent
   * is still there and logged in, as the old resume did (决定 25(d)). What stops it, or null.
   */
  private async beforeRestart(session: FactRow): Promise<ProtocolError | null> {
    if (!this.c.gateway.isOnline(session.deviceId)) return OFFLINE;
    const resolved = await resolveSelection(
      this.c.directory,
      session.deviceId,
      runOf(this.c.db, session.issueId).projectId,
      session,
      session.planMode,
      true,
      session.claudeCredentialUserId ?? undefined,
    );
    // Claude may have been paused while the Agent was asked: checked again before anything is written.
    assertClaudeAllowed(this.c.db, session.deviceId, session.agent);
    return resolved.error ?? null;
  }

  /** Ends the current turn; the process stays (the old interrupt). */
  interrupt(sessionId: string): Promise<SessionView> {
    return this.c.withIssueCommand(requireUserSession(this.c.db, sessionId).issueId, async () => {
      await this.afterRelease(sessionId);
      const session = this.requireAlive(sessionId);
      const mark = outboxMark(this.c.db);
      let activityId = '';
      const key = this.write((tx, timestamp, events) => {
        const outcome = this.c.api.interrupt(tx, sessionId);
        const recorded = recordActivity(tx, { issueId: session.issueId, sessionId, kind: 'interrupt', data: {} }, timestamp);
        activityId = recorded.id;
        events.push(...recorded.webEvents);
        // Only a turn gets a command of its own; otherwise the last one is an older interrupt's (审阅组 6 B10).
        return outcome === 'turn' ? this.c.api.lastCommand(sessionId, 'interrupt', tx)?.key : undefined;
      });
      if (!key) return this.view(sessionId);
      // The device not answering within the time limit is as sent (stop-ack-later): one limit in all, as the old
      // module's one command, not a second one for the process's answer.
      if (!(await this.answered(sessionId, key))) return this.view(sessionId);
      // A session that starts gets its interrupt once it runs (D7): there is no process to answer it yet.
      if (session.status !== 'running') return this.view(sessionId);
      // What the process made of it, as the old module waited for its command (决定 28 D3): refused, the activity
      // says why and the user gets the process's error. Not told within the time limit: as sent (stop-ack-later).
      const answer = await this.wait(sessionId, () => interruptAnswer(this.c.db, sessionId, mark));
      if (answer?.error) {
        const error = answer.error;
        this.write((tx, timestamp, events) => void events.push(...markActivityFailed(tx, activityId, error.message, timestamp)));
        throw commandFailed(error);
      }
      return this.view(sessionId);
    });
  }

  // ---- requests ----

  /** The user's answer to a question (the old answerQuestion): native while the process waits on it, a message otherwise. */
  answerQuestion(sessionId: string, requestId: string, submission: Submission): Promise<ItemView> {
    return this.c.withIssueCommand(requireUserSession(this.c.db, sessionId).issueId, async () => {
      const key = { kind: 'answer' as const, sessionId, requestId };
      this.c.inFlight.requireFree(key);
      const session = this.requireReachable(sessionId, requestId);
      const request = requirePendingQuestion(this.c.db, sessionId, requestId);
      this.c.worktrees.requireUsable(session.issueId, session.cwd);
      this.requireNotCompacting(session);
      const adapter = this.c.agents.get(session.agent);
      const reply = replyOf(request, (view) => adapter.answerQuestion(view, answersById(submission)));
      return this.c.inFlight.run(key, () =>
        this.answer(session, requestId, { ...reply, submission: submission as unknown as Record<string, unknown> }),
      );
    });
  }

  cancelQuestion(sessionId: string, requestId: string): Promise<ItemView> {
    const db = this.c.db;
    return this.c.withIssueCommand(requireUserSession(db, sessionId).issueId, async () => {
      const session = requireOpen(db, sessionId);
      requireWritable(session);
      if (!this.c.gateway.isOnline(session.deviceId)) throw commandFailed(OFFLINE);
      const data = requirePendingQuestion(db, sessionId, requestId);
      const request = data.request;
      if (request.kind !== 'question' || !request.questions?.length) throw invalidRequest('无法识别这个提问');
      if (data.answerDelivery === 'pending' || data.answerDelivery === 'unknown') throw deliveryUnresolved();
      const key = { kind: 'answer' as const, sessionId, requestId };
      this.c.inFlight.requireFree(key);
      let native: RequestReply['native'] = null;
      if (session.status === 'running' && !data.detached && request.native) {
        assertClaudeAllowed(db, session.deviceId, session.agent);
        const message = composeReply({
          kind: 'question_cancelled',
          agent: session.agent,
          questions: request.questions,
        });
        native =
          session.agent === 'agy'
            ? { action: 'cancel' }
            : session.agent === 'claude'
              ? { behavior: 'deny', message }
              : { $error: { code: -32000, message } };
      }
      return this.c.inFlight.run(key, () => this.cancel(sessionId, requestId, native));
    });
  }

  /** The command can arrive before the replica or its closing event. Only this attempt's error counts. */
  private async cancel(sessionId: string, requestId: string, native: RequestReply['native']): Promise<ItemView> {
    const inputId = crypto.randomUUID();
    this.write((tx) => this.c.api.cancelRequest(tx, sessionId, requestId, { inputId, native }));
    const db = this.c.db;
    const outcome = await this.wait(sessionId, () => {
      const data = requireRequest(db, sessionId, requestId).data;
      if (data.state !== 'pending') {
        if (data.closedReason !== 'user') throw notPending();
        return requestClosedSeen(db, sessionId, requestId) ? true : undefined;
      }
      const command = this.c.api.command(sessionId, inputId, db);
      if (command?.state === 'failed') throw refusal(protocolError(command.error));
      if (data.cancelInputId !== inputId) return undefined;
      if (data.answerDelivery === 'failed')
        throw refusal(data.answerError ?? { code: 'cancel_refused', message: 'Agent 没有收到取消提问的请求，可以重试' });
      return data.answerDelivery === 'unknown' ? true : undefined;
    });
    const item = getRequest(db, sessionId, requestId);
    return !outcome && item.kind === 'request' && item.state === 'pending' ? { ...item, answerDelivery: 'pending' } : item;
  }

  /**
   * The user's decision on a tool the Agent asked to use (the old decidePermission). Only the process decides one
   * (C-2): a session not running is refused; a request its process gave up meanwhile is not found.
   */
  decidePermission(sessionId: string, requestId: string, decision: PermissionDecision): Promise<ItemView> {
    return this.c.withIssueCommand(requireUserSession(this.c.db, sessionId).issueId, async () => {
      const key = { kind: 'permission' as const, sessionId, requestId };
      this.c.inFlight.requireFree(key);
      const session = requireOpen(this.c.db, sessionId);
      requireWritable(session);
      // Only the process decides one (C-2): checked at the entrance, before the request.
      if (session.status !== 'running')
        throw new AppError(409, 'session_not_running', '会话不在运行，权限请求已经没有进程在等');
      const request = requirePendingPermission(this.c.db, sessionId, requestId);
      assertClaudeAllowed(this.c.db, session.deviceId, session.agent);
      if (!this.c.gateway.isOnline(session.deviceId)) throw commandFailed(OFFLINE);
      const adapter = this.c.agents.get(session.agent);
      if (!adapter.decidePermission) throw invalidRequest('这个 Agent 没有权限请求');
      const interaction = adapter.decidePermission(request, decision);
      if (interaction.type !== 'respond') throw invalidRequest('这个 Agent 没有权限请求');
      const reply: Reply = {
        native: interaction.response,
        // None: a permission is decided only by its process.
        message: null,
        submission: decision as unknown as Record<string, unknown>,
      };
      return this.c.inFlight.run(key, () => this.answer(session, requestId, reply, { cancelled: 'not_found' }));
    });
  }

  /**
   * Sends the annotations on a version of the plan to the session that submitted it (the old revisePlan): the version
   * is decided revise with them in the transaction that writes the answer; refused on the device, it waits again.
   */
  revisePlan(address: VersionAddress, review: Review): Promise<IssueItemVersionView> {
    return this.c.withIssueCommand(address.issueId, async () => {
      const { version, request } = requirePendingVersion(this.c.db, address);
      if (!request)
        throw new AppError(
          409,
          'plan_source_removed',
          '交这一版的会话已删除，不能发回；可以执行这一版，或者新开会话修订 plan',
        );
      const { sessionId } = request;
      const { requestId } = request.data;
      const asked = requireOpen(this.c.db, sessionId);
      requireWritable(asked);
      this.c.worktrees.requireUsable(asked.issueId, asked.cwd);
      const key = { kind: 'version' as const, versionId: version.id };
      return this.c.inFlight.run(key, async () => {
        checkReview(review, 'send');
        const session = this.requireReachable(sessionId);
        this.requireNotCompacting(session);
        requirePendingVersion(this.c.db, address);
        const adapter = this.c.agents.get(session.agent);
        const reply = replyOf(request.data, (view) => adapter.revisePlan(view, review));
        // Going as a message, it waits for an answer still on its way here (in its checks before a restart), as the
        // old module's message did.
        if (reply.native === null) this.c.inFlight.requireNoAnswerIn(sessionId);
        const decided = { ...writtenOn(review), decision: 'revise' as const };
        await this.answer(
          session,
          requestId,
          { ...reply, submission: review as unknown as Record<string, unknown> },
          {
            write: (tx, timestamp) => [updateVersion(tx, version.id, { ...decided, decidedAt: timestamp }, timestamp)],
            // Late (审阅组 6 S1) the version may have gone on: only the decision this answer wrote is taken back.
            undo: (tx, timestamp) =>
              tx.select({ decision: issueItemVersions.decision }).from(issueItemVersions).where(eq(issueItemVersions.id, version.id)).get()?.decision === 'revise'
                ? [updateVersion(tx, version.id, { decision: null, decidedAt: null }, timestamp)]
                : [],
          },
        );
        return versionView(this.c.db, version.id);
      });
    });
  }

  // ---- the context, the process, the usage limit ----

  /**
   * A manual compaction (the old compact, without the reply held for after it: 问题 2「压缩」). A paused session is
   * brought back for it by the device. Waits for the compaction to show or the command to be refused; a paused
   * session's for its start's result first (spec 时限表「压缩时先恢复的那一段」, 审阅组 6 S4).
   */
  compact(sessionId: string): Promise<{ session: SessionView; startError: ProtocolError | null }> {
    return this.c.withIssueCommand(requireUserSession(this.c.db, sessionId).issueId, async () => {
      const session = requireOpen(this.c.db, sessionId);
      requireWritable(session);
      this.c.inFlight.requireNoAnswerIn(sessionId);
      const view = this.view(sessionId);
      const idle = session.status === 'running' && !view.busy;
      if (
        this.compactWaits(sessionId) ||
        session.compaction ||
        view.waitingForUser ||
        session.interruptPending ||
        session.backgroundTasks ||
        session.usageLimit ||
        !(idle || (view.paused && view.canResume))
      )
        throw new AppError(409, 'session_not_idle', '会话现在不能压缩上下文');
      this.c.worktrees.requireUsable(session.issueId, session.cwd);
      assertClaudeAllowed(this.c.db, session.deviceId, session.agent);
      if (!this.c.gateway.isOnline(session.deviceId)) throw commandFailed(OFFLINE);
      const mark = outboxMark(this.c.db);
      const key = this.write((tx) => {
        this.c.api.compact(tx, sessionId);
        return this.c.api.lastCommand(sessionId, 'compact', tx)?.key;
      });
      const outcome = await this.wait(sessionId, () => {
        const command = key ? this.c.api.command(sessionId, key, this.c.db) : undefined;
        if (command?.state === 'failed') throw refusal(protocolError(command.error));
        if (!idle) return key ? startOutcome(this.c.db, this.c.api, sessionId, mark, key) : undefined;
        return this.factsNow(sessionId).compaction ? true : undefined;
      });
      const startError = outcome !== undefined && outcome !== true && !outcome.ok ? outcome.error : null;
      return { session: this.view(sessionId), startError };
    });
  }

  /**
   * Its user releases the session's process (the old release by hand). Refused while a command of the user's to the
   * issue is under way (C-4), and for what the old module refused it for; the device has the last word.
   */
  async release(sessionId: string): Promise<void> {
    const { issueId } = requireUserSession(this.c.db, sessionId);
    if (this.c.issueBusy(issueId)) throw new AppError(409, 'session_not_idle', 'Issue 有命令正在提交，请稍后');
    await this.c.withIssueCommand(issueId, async () => {
      const session = requireOpen(this.c.db, sessionId);
      requireWritable(session);
      const blocker = releaseBlocker(this.c, session, this.view(sessionId));
      if (blocker) throw new AppError(409, 'session_not_idle', `会话现在不能释放：${blocker}`);
      const key = this.write((tx) => {
        this.c.api.release(tx, sessionId);
        return this.c.api.lastCommand(sessionId, 'release', tx)?.key;
      });
      if (key)
        await this.answered(
          sessionId,
          key,
          (error) => new AppError(409, 'session_not_idle', `会话现在不能释放：${blockerText(error.message)}`),
        );
    });
  }

  /**
   * The user continues after the usage limit now (the old continueAfterLimit): the words of a continue as an input,
   * which brings an ended session back; the wait ends on the device.
   */
  continueAfterLimit(sessionId: string): Promise<StartResult> {
    const initial = requireUserSession(this.c.db, sessionId);
    return this.c.withIssueCommand(initial.issueId, () =>
      this.c.inFlight.run({ kind: 'continue', sessionId }, async () => {
        const session = requireCurrent(this.c.db, sessionId);
        requireWritable(session);
        if (session.usageLimit?.phase === 'continuing')
          throw new AppError(409, 'continue_in_progress', '正在继续，请稍后');
        if (runOf(this.c.db, session.issueId).status !== 'usage_limited')
          throw new AppError(409, 'not_usage_limited', '这个会话没有在等待额度');
        assertClaudeAllowed(this.c.db, session.deviceId, session.agent);
        if (session.status === 'starting') throw new AppError(409, 'session_starting', '会话正在恢复，请稍后再试');
        if (!isAlive(session) && !canResume(session))
          throw new AppError(409, 'session_not_running', '会话不在运行，也不能恢复');
        if (!this.c.gateway.isOnline(session.deviceId)) throw commandFailed(OFFLINE);
        this.c.inFlight.requireNoAnswerIn(sessionId);
        if (!isAlive(session)) {
          this.c.worktrees.requireUsable(session.issueId, session.cwd);
          // The process starts again: the Agent is asked first, as the old way did before it changed the wait.
          const unready = await this.beforeRestart(session);
          if (unready) return { issue: this.c.issueView(this.c.db, session.issueId), startError: unready };
        }
        this.requireNotCompacting(session);
        const mark = outboxMark(this.c.db);
        const inputId = this.write((tx, timestamp, events) => {
          const id = this.c.api.send(tx, sessionId, composeReply({ kind: 'usage_limit_continue' }), {
            origin: 'usage_limit_manual',
          });
          events.push(
            ...recordActivity(
              tx,
              {
                issueId: session.issueId,
                sessionId,
                kind: 'usage_limit_continued',
                data: { by: 'manual', resumed: !isAlive(session) },
              },
              timestamp,
            ).webEvents,
          );
          return id;
        });
        const outcome = await this.wait(sessionId, () =>
          isAlive(session)
            ? this.inputOutcome(sessionId, inputId)
            : startOutcome(this.c.db, this.c.api, sessionId, mark, inputId),
        );
        // A process that is there and does not take the words: the request fails, as a message's (a start is a startError).
        if (isAlive(session) && outcome && !outcome.ok) throw refusal(outcome.error);
        return {
          issue: this.c.issueView(this.c.db, session.issueId),
          startError: outcome && !outcome.ok ? outcome.error : null,
        };
      }),
    );
  }

  /**
   * The usage limit's wait is the user's from now on: no automatic continue, and the activity of it (the old
   * cancelAutoContinue). None scheduled: no_auto_continue, as there. The answer has the wait as the device made it
   * (审阅组 6 S2): the old module changed it in the same call, the device does a command later.
   */
  async cancelAutoContinue(sessionId: string) {
    const session = requireCurrent(this.c.db, sessionId);
    requireWritable(session);
    if (session.usageLimit?.phase !== 'waiting' || session.usageLimit.continueAt === null)
      throw new AppError(409, 'no_auto_continue', '没有排定的自动继续');
    const key = this.write((tx, timestamp, events) => {
      this.c.api.configure(tx, sessionId, { quota: 'manual' });
      const command = this.c.api.lastCommand(sessionId, 'configure', tx)?.key;
      events.push(
        ...recordActivity(
          tx,
          { issueId: session.issueId, sessionId, kind: 'usage_limit_auto_cancelled', data: {} },
          timestamp,
        ).webEvents,
      );
      return command;
    });
    // Until the wait reads as the user's (or no longer waits: the continue came first), or the device refused. Not
    // answered in time: the view as it is, the command goes on.
    const refused = await this.wait(sessionId, () => {
      const command = key ? this.c.api.command(sessionId, key, this.c.db) : undefined;
      if (command?.state === 'failed') return command;
      const wait = this.factsNow(sessionId).usageLimit;
      return wait?.phase !== 'waiting' || wait.continueAt === null ? command : undefined;
    });
    if (refused?.state === 'failed') throw refusal(protocolError(refused.error));
    // The wait is part of the issue's view: a newer copy of it goes out, as the old module's makeManual made one.
    this.write((tx, timestamp, events) => {
      events.push(...issueChanged(tx, session.issueId, timestamp, 'touched'));
    });
    return this.c.issueView(this.c.db, session.issueId);
  }

  // ---- reads ----

  get(sessionId: string): SessionView {
    return this.view(sessionId);
  }

  // ---- internals ----

  /** The old requireAlive: the session's process is there, and so is its device. */
  private requireAlive(sessionId: string): FactRow {
    const session = requireOpen(this.c.db, sessionId);
    requireWritable(session);
    assertClaudeAllowed(this.c.db, session.deviceId, session.agent);
    if (!isAlive(session)) throw new AppError(409, 'session_not_running', '会话不在运行，请先恢复');
    if (!this.c.gateway.isOnline(session.deviceId)) throw commandFailed(OFFLINE);
    return session;
  }

  /** The old requireReachable: the session takes a message now, or can be brought back with one. */
  private requireReachable(sessionId: string, questionId?: string): FactRow {
    const session = requireOpen(this.c.db, sessionId);
    requireWritable(session);
    assertClaudeAllowed(this.c.db, session.deviceId, session.agent);
    if (session.status === 'starting' && !(questionId && requirePendingQuestion(this.c.db, sessionId, questionId).detached))
      throw new AppError(409, 'session_starting', '会话正在恢复，请稍后再试');
    if (!isAlive(session) && !canResume(session))
      throw new AppError(409, 'session_not_running', '会话不在运行，也不能恢复');
    if (!this.c.gateway.isOnline(session.deviceId)) throw commandFailed(OFFLINE);
    return session;
  }

  /** What becomes an input waits while a compaction is under way: shown, or asked for and not answered yet. */
  private requireNotCompacting(session: FactRow): void {
    if (session.compaction || this.compactWaits(session.id)) throw sessionCompacting();
  }

  private compactWaits(sessionId: string): boolean {
    return this.c.api.lastCommand(sessionId, 'compact', this.c.db)?.state === 'waiting';
  }

  /**
   * Writes the answer (and what the business records with it: extra.write), then waits for the request answered, or
   * the input it went as on the timeline. Refused on the device: extra.undo, and the device's error. cancelled
   * not_found: a request its process gave up meanwhile is not found (C-2). By the time limit: the item as it is, its
   * answer on its way.
   */
  private async answer(
    session: FactRow,
    requestId: string,
    reply: Reply,
    extra: {
      cancelled?: 'not_found';
      write?: (tx: Tx, timestamp: string) => WebEvent[];
      undo?: (tx: Tx, timestamp: string) => WebEvent[];
    } = {},
  ): Promise<ItemView> {
    const sessionId = session.id;
    this.c.reporter.cancel(sessionId);
    const inputId = crypto.randomUUID();
    // The answer to a request whose process is gone goes as a message that brings the session back: the answer waits
    // for that start, and a start that fails is the answer's error, as the old module's resume with the answer.
    const resuming = !isAlive(session);
    // It brings the session back as the old module's answer did, by its resume: the same checks before the start.
    if (resuming) {
      const unready = await this.beforeRestart(session);
      if (unready) throw commandFailed(unready);
      await this.c.deliverAttachments(session.deviceId, session.issueId);
      // The request may have gone meanwhile (its old process's cancellation, late): checked again before it is sent.
      if (requireRequest(this.c.db, sessionId, requestId).data.state !== 'pending') throw notPending();
    }
    // A message that interrupts first (Codex's overall answer) waits for the interrupt's result on the device: refused,
    // it does not go, and the answer is refused with the process's error as the old module's (决定 28 D5).
    const interrupting = !resuming && reply.native === null && reply.message?.interrupt === true;
    const mark = outboxMark(this.c.db);
    this.write((tx, timestamp, events) => {
      events.push(...reclaim(tx, requireSession(tx, sessionId), timestamp));
      events.push(...(extra.write?.(tx, timestamp) ?? []));
      this.c.api.answer(tx, sessionId, requestId, { ...reply, inputId });
      events.push(...leaveQueue(tx, session, timestamp));
      return inputId;
    });
    // The request's own item (a plan reads as its version says, decided in the transaction above).
    const settled = () => {
      const data = requireRequest(this.c.db, sessionId, requestId).data as RequestRow['data'] & {
        answerInputId?: string;
        answerError?: { code: string; message: string };
      };
      const { state, answerDelivery } = data;
      if (state === 'cancelled' && extra.cancelled === 'not_found')
        throw new AppError(409, 'request_not_found', '这个请求已经不在等了');
      // Answered: by this answer, a message to a process already back too (审阅组 7 B2). Its attention cleared first:
      // the rows and the events come up from the device separately.
      const closed = () => (requestClosedSeen(this.c.db, sessionId, requestId) ? { ok: true as const } : undefined);
      if (state === 'answered') return closed();
      if (resuming && state !== 'cancelled') return startOutcome(this.c.db, this.c.api, sessionId, mark, inputId);
      if (state === 'cancelled') return closed();
      if (interrupting) {
        const said = interruptAnswer(this.c.db, sessionId, mark);
        if (said?.error) return { ok: false as const, error: said.error };
        // No word yet: the device holds the message for it. One that went all the same had no interrupt to wait for
        // (there was no turn), and the device says nothing then. A failed one waits for the word too: the rows and
        // the events come up from the device separately.
        const delivery = this.c.api.input(sessionId, inputId, this.c.db)?.delivery;
        if (!said && delivery !== 'delivered' && delivery !== 'unknown') return undefined;
      }
      if (this.c.api.input(sessionId, inputId, this.c.db)?.item != null) return { ok: true as const };
      const command = this.c.api.command(sessionId, inputId, this.c.db);
      if (command?.state === 'failed') return { ok: false as const, error: protocolError(command.error) };
      if (command?.state !== 'done') return undefined;
      // A permission whose process is gone is decided by no one: the device leaves it as it is.
      if (data.request.kind === 'permission' && data.detached) return { ok: true as const };
      // The device's result may come ahead of the rows the answer changed (审阅组 6 B4): its delivery counts once the
      // request says it is this answer's, not an earlier one's (审阅组 7 B2).
      if (data.answerInputId !== inputId) return undefined;
      // The process refused this native answer: the user may answer again, with the process's error as the old
      // module's from session.answer.
      if (answerDelivery === 'failed')
        return { ok: false as const, error: data.answerError ? protocolError(data.answerError) : ANSWER_REFUSED };
      return undefined;
    };
    const outcome = await this.wait(sessionId, settled);
    if (!outcome) {
      // The call returns, the answer goes on (commands wait for the device): refused after all, its write is taken back.
      if (extra.undo) void this.undoWhenRefusedLater(sessionId, settled, extra.undo);
      const item = getRequest(this.c.db, sessionId, requestId);
      return item.kind === 'request' && item.state === 'pending'
        ? ({ ...item, answerDelivery: 'pending' } as ItemView)
        : item;
    }
    if (!outcome.ok) {
      if (extra.undo) this.write((tx, timestamp, events) => void events.push(...extra.undo!(tx, timestamp)));
      throw refusal(outcome.error);
    }
    return getRequest(this.c.db, sessionId, requestId);
  }

  /**
   * An answer that was not settled by the time limit and was answered all the same (审阅组 6 S1): if the device refuses it
   * later, what was written with it (extra.undo) is taken back, as the old module did before it answered 504. Looks for
   * as long as a device comes back with a command's result; ends with the session's data gone or the answer settled.
   */
  private async undoWhenRefusedLater(
    sessionId: string,
    settled: () => { ok: true } | { ok: false; error: ProtocolError } | undefined,
    undo: (tx: Tx, timestamp: string) => WebEvent[],
  ): Promise<void> {
    try {
      const outcome = await settleWithin(this.c.api, sessionId, settled, {
        timeoutMs: LATE_REFUSAL_MS,
        pollMs: 1000,
        ...(this.c.timers ? { timers: this.c.timers } : {}),
      });
      if (outcome && !outcome.ok) this.write((tx, timestamp, events) => void events.push(...undo(tx, timestamp)));
    } catch {
      // The request went (cancelled), or the session or the database is gone: nothing left to take back.
    }
  }

  /** An input's fate: on the timeline (its item), or refused by the device; undefined while neither. */
  private inputOutcome(
    sessionId: string,
    inputId: string,
  ): { ok: true; item: ItemView } | { ok: false; error: ProtocolError } | undefined {
    const state = this.c.api.input(sessionId, inputId, this.c.db);
    if (state?.item != null) {
      const { detail: _detail, ...item } = getItem(this.c.db, sessionId, state.item);
      return { ok: true, item: asRead(this.c.db, item as ItemView, isClosed(this.c.db, sessionId)) };
    }
    const command = this.c.api.command(sessionId, inputId, this.c.db);
    if (command?.state === 'failed') return { ok: false, error: protocolError(command.error) };
    return undefined;
  }

  /** Waits for the device to answer a command; refused: its error (or what refused makes of it). */
  /** Whether the device answered the command within the time limit; refused, throws. */
  private async answered(
    sessionId: string,
    key: string,
    refused: (error: ProtocolError) => unknown = refusal,
  ): Promise<boolean> {
    const command = await this.wait(sessionId, () => {
      const outcome = this.c.api.command(sessionId, key, this.c.db);
      return outcome && outcome.state !== 'waiting' ? outcome : undefined;
    });
    if (command?.state === 'failed') throw refused(protocolError(command.error));
    return command !== undefined;
  }

  private wait<T>(sessionId: string, check: () => T | undefined): Promise<T | undefined> {
    return settleWithin(this.c.api, sessionId, check, {
      timeoutMs: this.c.commandTimeoutMs,
      ...(this.c.timers ? { timers: this.c.timers } : {}),
    });
  }

  /** One transaction: the command and what goes with it; its events pushed once it committed. SessionsError as the user reads it. */
  private write<T>(work: (tx: Tx, timestamp: string, events: WebEvent[]) => T): T {
    const events: WebEvent[] = [];
    let result: T;
    try {
      result = this.c.db.transaction((tx) => work(tx, this.c.now().toISOString(), events) as never) as T;
    } catch (error) {
      throw appErrorOf(error);
    }
    this.c.publish(events);
    return result;
  }

  /** The device is releasing the session's process: its stop is out and has no outcome yet. */
  private releasing(sessionId: string): boolean {
    const row = this.c.db
      .select({ status: asReplicaSessions.status, runSeq: asReplicaSessions.runSeq, release: asReplicaSessions.release })
      .from(asReplicaSessions)
      .where(eq(asReplicaSessions.id, sessionId))
      .get();
    return row?.status === 'running' && row.release?.runSeq === row.runSeq;
  }

  /**
   * A command to a session being released waits for the release's outcome, as the old module's commands queued
   * behind it: ended, they find the session paused; given up on, as it was.
   */
  private async afterRelease(sessionId: string): Promise<void> {
    if (this.releasing(sessionId)) await this.wait(sessionId, () => (this.releasing(sessionId) ? undefined : true));
  }

  private factsNow(sessionId: string): FactRow {
    return requireOpen(this.c.db, sessionId);
  }

  private view(sessionId: string): SessionView {
    return sessionView(this.c.db, requireSession(this.c.db, sessionId));
  }
}

/**
 * The user's own words recorded on the issue (the old prepareSend's activity). The device has no item of the message
 * yet: it is pushed as on its way, and points at the item once there is one (pointAt).
 */
function userMessage(tx: Tx, session: FactRow, text: string, timestamp: string): { id: string; webEvents: WebEvent[] } {
  return recordActivity(
    tx,
    {
      issueId: session.issueId,
      sessionId: session.id,
      kind: 'user_message',
      data: { excerpt: text.slice(0, 300), length: text.length },
    },
    timestamp,
  );
}

/**
 * The user's resume as the old prepareResume recorded it: a start of the session with their words, not a message
 * (its item is pointed at once the device has it, anchorStart).
 */
function resumedByUser(tx: Tx, session: FactRow, text: string, timestamp: string): WebEvent[] {
  return recordActivity(
    tx,
    {
      issueId: session.issueId,
      sessionId: session.id,
      kind: 'session_started',
      data: {
        name: session.name,
        trigger: 'resume',
        agent: session.agent,
        model: session.model,
        effort: session.effort,
        text: text.slice(0, 300),
      },
    },
    timestamp,
  ).webEvents;
}

/**
 * An answer to the main session's request while the issue queued: the issue goes on, out of the queue (B-5, KI-155
 * ④; the old reviseSelected did it for a plan sent back).
 */
function leaveQueue(tx: Tx, session: FactRow, timestamp: string): WebEvent[] {
  if (runOf(tx, session.issueId).status !== 'waiting') return [];
  if (findSessionOfIssue(tx, session.issueId)?.id !== session.id) return [];
  return setRunStatus(tx, session.issueId, { status: 'running', errorText: null }, timestamp);
}

/**
 * Both ways an answer can go, from the agent's adapter: as the process takes it (the request as it is) and as a
 * message (as for a request no process holds). The device picks by what the process holds then.
 */
function replyOf(request: RequestView, encode: (view: RequestView) => Interaction): Omit<Reply, 'submission'> {
  // A request its process no longer holds has only the message, said as detached (审阅组 6 B5).
  if (request.detached === true) return { native: null, message: messageOf(encode(request)) };
  const live = encode({ ...request, detached: false } as unknown as RequestView);
  const gone = live.type === 'respond' ? encode({ ...request, detached: true } as unknown as RequestView) : live;
  return { native: live.type === 'respond' ? live.response : null, message: messageOf(gone) };
}

/** The words of an interaction that is not a native reply; none when it is one. */
function messageOf(gone: Interaction): Omit<Reply, 'submission'>['message'] {
  return gone.type === 'respond'
    ? null
    : { text: gone.text, origin: gone.origin, interrupt: gone.type === 'interrupt_then_message' };
}

function protocolError(error: { code: string; message: string } | null): ProtocolError {
  return { code: error?.code ?? 'command_failed', message: error?.message ?? '命令没有执行' };
}

/** A command the device refused: the package's own refusals as they are when thrown here, the device's errors as they are. */
function refusal(error: ProtocolError): unknown {
  if (error.code === 'request_delivery_unresolved') return deliveryUnresolved();
  const sessions = appErrorOf(new SessionsError(error.code as SessionsError['code'], error.message));
  return SESSIONS_CODES.has(error.code) ? sessions : commandFailed(error);
}

const SESSIONS_CODES = new Set(['session_dead', 'session_compacting', 'session_not_idle', 'claude_halted', 'not_found']);

/** What the package throws at a command, as the user reads it. */
function appErrorOf(error: unknown): unknown {
  if (error instanceof RequestDeliveryUnresolved) return deliveryUnresolved();
  if (!(error instanceof SessionsError)) return error;
  switch (error.code) {
    case 'session_dead':
      return readOnly();
    case 'session_compacting':
      return sessionCompacting();
    case 'session_not_idle':
      return new AppError(409, 'session_not_idle', '会话现在不能压缩上下文');
    case 'claude_halted':
      return new AppError(409, 'claude_halted', 'Claude 保护暂停中');
    case 'not_found':
      return new AppError(404, 'not_found', '没有这条会话');
    default:
      return new AppError(409, error.code, error.message);
  }
}

/** How long an answer that outlived the time limit is followed for a refusal. */
const LATE_REFUSAL_MS = 10 * 60_000;

/** The old module's (continuation.ts requireNoCompetingInput). */
/** The process refused the native answer; the device keeps no more than that it failed. */
const ANSWER_REFUSED: ProtocolError = { code: 'answer_refused', message: 'Agent 没有收下这个回答，可以再回答一次' };

function deliveryUnresolved(): AppError {
  return new AppError(409, 'request_delivery_unresolved', '已有输入正在发送或送达情况未知，请先确认会话记录，不能重复提交旧回答');
}

/** The old module's reasons a session may not be released (idle-watch.ts releaseBlocker), on what the server can see. */
function releaseBlocker(c: CommandContext, session: FactRow, view: SessionView): string | null {
  if (session.role !== 'coding') return '不是 Issue 的会话';
  if (session.status !== 'running') return '会话的进程不在运行';
  if (!session.agentSessionId) return 'Agent 没有报告过会话 ID，释放之后不能恢复';
  if (session.compaction) return '正在压缩上下文';
  // A turn in progress counts as waiting only for a request the user can see (the old module's, the package's holds).
  if (view.busy && session.turnActive && !view.waitingForUser) return 'Agent 正在工作';
  if (session.backgroundTasks > 0) return '有后台任务在跑';
  if (session.interruptPending) return '正在打断';
  if (session.usageLimit) return '在等额度';
  if (session.reportStatus === 'reporting') return 'Reporter 正在整理这个回合';
  if (!c.gateway.isOnline(session.deviceId)) return '设备不在线';
  return null;
}

/** The device's reasons (the package's idle.ts releaseBlocker) in the old module's words. */
const BLOCKERS: Record<string, string> = {
  'the process is not running': '会话的进程不在运行',
  'its user is stopping it': '正在停止',
  'it is being released': '正在释放',
  'the Agent reported no session id: it could not be resumed': 'Agent 没有报告过会话 ID，释放之后不能恢复',
  'a compaction is under way': '正在压缩上下文',
  'background tasks run': '有后台任务在跑',
  'the Agent is at work': 'Agent 正在工作',
  'an interrupt is under way': '正在打断',
  'it waits for its usage limit': '在等额度',
  'its device could not be reached': '设备不在线',
  'a request is being answered by the device': '有输入正在发送或送达情况未知',
  'an input is on its way or its delivery is unknown': '有输入正在发送或送达情况未知',
  'an answer is on its way, or a permission waits for its user': '有权限请求在等你决定',
  'the device cannot take it now': 'Claude 保护暂停中',
};

function blockerText(message: string): string {
  const reason = message.replace(/^the session cannot be released now: /, '');
  return BLOCKERS[reason] ?? reason;
}
