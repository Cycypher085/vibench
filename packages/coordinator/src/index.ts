import { artifactByFile } from './components/artifacts.ts';
import { questionRow, questions } from './components/questions.ts';
import {
  readTasks,
  readFlags,
  readWorkers,
  readWorker,
  ownerOfSession,
  threadState,
  readThreadPage,
  readEntry,
  blockPlacement,
  readBlocks,
  tasksWithNotes,
  workerMessage,
  readArtifacts,
  entryFiles,
  readReplyFile,
  questionReferences,
  taskEvidence,
} from './reads.ts';
import { mcp, toolInfo } from './tools/mcp.ts';
import { resolveCaller, type CallerPath } from './tools/caller.ts';
import { preferenceTools } from './tools/preference-tools.ts';
import {
  changePreference,
  inspectPreference,
  previewPreference,
  startPreference,
  PreferenceError,
} from './preference/runtime.ts';
export { PreferenceError };
export { previewModels } from './preference/runtime.ts';
export { ROUTER_AGENTS } from './preference/router-agents.ts';
import { toolsFor } from './tools/table.ts';
import { coordinatorRow } from './context.ts';
import { workerMessageTool, notifyRouterTool, workerNoteTool, workTools } from './tools/work-tools.ts';
import { artifactTool } from './tools/artifact-tool.ts';
import { scheduleDeliveries } from './control/attachments.ts';
import { scheduleReplyFiles } from './files/reply-files.ts';
// @vibench/coordinator: the coordinator (kb/plans/coordinator/index.md). Phase 5
// (kb/plans/coordinator/coordinator-loop.md) is its main loop: the Thread, batches, the Router's run
// and its seam with the sessions package, retries; tools only a few; the host's reads (src/reads.ts) and
// the change notice.
//
// Four parts, depending downwards only (kb/docs/coordinator/foundation/02-modules.md): the control layer
// (src/control/, src/tools/), the work layer (phase 6), the Composer (src/composer/) and the components
// (src/components/).

import { and, eq } from 'drizzle-orm';
import { markActive, markRead } from './store.ts';
import {
  answerGroup,
  create,
  type CreateInput,
  type CoordinatorTransaction,
  end,
  handBack,
  archiveWorker,
  takeOver,
  interruptWorker,
  cancelMessage,
  type NewAttachment,
  reopen,
  type SayOptions,
  retryRouter,
  say,
  switchRouterModel,
  type RouterModelInput,
  type RouterThresholdInput,
  setRouterSwitchThreshold,
  switchRouterSession,
  setWorkerDisplay,
  type WorkerDisplay,
  switchWorkerSession,
  rename,
} from './commands.ts';
import { nextInputSwitch } from './workers/sessions.ts';
import { type Ctx, type DeviceFiles, makeCtx, routerContextLimit } from './context.ts';
import { createReports, pump } from './control/delivery.ts';
import { makeKick, tick } from './control/kick.ts';
import { CLOCKS, type Clock } from './clocks/index.ts';
import { createHarness, type Harness } from './control/router-harness.ts';
import type { RouterFactory } from './control/router.ts';
import { onSessionEvent } from './events.ts';
import { type AgentCatalog, CoordinatorsError, type CoordinatorsHost, OWNER, type Tx } from './host.ts';
import {
  type BatchView,
  getCoordinator,
  listCoordinators,
  readBatch,
  readDecisions,
  readReminders,
  readStatus,
  readThread,
  recentBatches,
  type StatusRead,
  type ThreadPage,
} from './reads.ts';
import {
  type CoordinatorRow,
  crdCoordinators,
  crdReadMarks,
  type DecisionRow,
  type EntryRow,
  type NoticeRow,
} from './schema.ts';
import {
  checkNotice,
  type NoticeCheck,
  openNotices,
  type PurgedNotice,
  purge as purgeNotices,
  settle as settleNotices,
} from './notices.ts';
import type {
  AttemptVia,
  EndCause,
  NoticeSettlement,
  QuestionAnswerInput,
  RouterSwitched,
  SwitchReason,
} from './types.ts';
import { routerTools } from './tools/router-tools.ts';
import { overviewTools } from './tools/overview-tools.ts';
import { overviewCard } from './components/overview-card.ts';
import { workReport } from './components/work-report.ts';
import { recapTools } from './tools/recap-tools.ts';
import { recapChoices } from './components/recap.ts';
import {
  callTool,
  callToolAsync,
  type ToolCaller,
  type ToolDef,
  toolJsonSchema,
  type ToolResult,
} from './tools/table.ts';

export { routerNeedsUser, routerRowNeedsUser } from './attention.ts';
export { workerIsWorking } from './workers/sessions.ts';
export { lastActivityAt } from './workers/stall.ts';
export { featureOn } from './features.ts';
export type { Clock, ClockName } from './clocks/index.ts';
export { ROUTER_MCP } from './composer/launch.ts';
export {
  checkDefaults,
  type CoordinatorTransaction,
  type CreateInput,
  type NewAttachment,
  type SayOptions,
} from './commands.ts';
export type { DeliverableFile, DeliveredFile, DeviceFiles, FileError, FilesResult } from './context.ts';
export { mentionedPaths } from './files/mentions.ts';
export { resolvePath } from './files/paths.ts';
export type {
  Attempt,
  AttemptKey,
  Delivered,
  Failure,
  Reply,
  RouterDescription,
  RouterEnv,
  RouterFactory,
  RouterReports,
  RouterRun,
  TurnRef,
} from './control/router.ts';
export {
  CoordinatorsError,
  DEFAULTS,
  OWNER,
  type CoordinatorFiles,
  type CoordinatorsDb,
  type CoordinatorsHost,
  type CoordinatorsLog,
  type CoordinatorsRefusal,
  type Tx,
} from './host.ts';
export type { BatchView, StatusRead, ThreadPage } from './reads.ts';
export type { NoticeCheck, PurgedNotice } from './notices.ts';
export { THREAD_PAGE } from './reads.ts';
export { markArtifactsCleared } from './store.ts';
export * from './schema.ts';
export { ToolRejection, toolJsonSchema } from './tools/table.ts';
export type {
  ToolCaller,
  ToolContext,
  PrepareContext,
  Prepared,
  ToolDef,
  ToolOutput,
  ToolResult,
} from './tools/table.ts';
export type * from './types.ts';

export interface RouterToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
export { threadLines } from './composer/thread.ts';

export { inspectionColumns } from './inspection.ts';

export interface HostTool {
  tool: ToolDef;
  for: 'router' | 'workers' | 'all';
}

export interface CoordinatorsOptions {
  /** Another run of the Router than the harness on host.sessions (the scripted one of the tests). */
  router?: RouterFactory;
  /** Host tools may have separate definitions for the Router and Workers. */
  tools?: HostTool[];
  /** The device's files other than through host.sessions (the tests'). */
  deviceFiles?: DeviceFiles;
  /** The clocks of 10b other than the package's five (the tests'), in the order they run. */
  clocks?: readonly Clock[];
}

export interface Coordinators {
  preparePreference(
    target: Pick<CreateInput, 'deviceId' | 'createdBy' | 'cwd'>,
    provider: Parameters<typeof startPreference>[1],
    start: Parameters<typeof startPreference>[2],
  ): Promise<ReturnType<typeof startPreference>>;
  /** What a start with no choices of its own would use, with the host's catalog. Stores nothing. */
  previewPreference(
    target: Parameters<typeof previewPreference>[1],
    catalog: AgentCatalog,
  ): ReturnType<typeof previewPreference>;
  reloadPreference(id: string): Promise<string[]>;
  create(input: CreateInput, scope?: CoordinatorTransaction): string;
  question(id: string, n: number): ReturnType<typeof questionRow>;
  questions(id: string): ReturnType<typeof questions>;
  answerGroup(id: string, group: number, items: readonly QuestionAnswerInput[], by: string, note?: string): number;
  markRead(id: string, user: string, seq: number): number | null;
  markActive(id: string, user: string, at: string): void;
  readMarks(user: string, id?: string): Map<string, number>;
  rename(id: string, title: string): void;
  /** cause: the host ends it by itself, for this reason; the record on the Thread keeps it. */
  end(id: string, cause?: EndCause, scope?: CoordinatorTransaction): { at: string; seq: number };
  reopen(id: string, scope?: CoordinatorTransaction): { at: string; seq: number };
  blocks(id: string, ns: number[]): BatchView[];
  tasksWithNotes(id: string): ReturnType<typeof tasksWithNotes>;
  workerMessage(id: string, name: string): ReturnType<typeof workerMessage>;
  entry(id: string, seq: number): ReturnType<typeof readEntry>;
  overviewCard(id: string): ReturnType<typeof overviewCard>;
  workReport(id: string): ReturnType<typeof workReport>;
  recap(id: string): ReturnType<typeof recapChoices>;
  threadState(id: string): ReturnType<typeof threadState>;
  threadPage(id: string, page?: ThreadPage): ReturnType<typeof readThreadPage>;
  blockPlacement(id: string, n: number): ReturnType<typeof blockPlacement>;
  artifactByFile(id: string, fileId: string): ReturnType<typeof artifactByFile>;
  /** Every version in submission order. */
  artifacts(id: string): ReturnType<typeof readArtifacts>;
  /** user.message attachments and worker.turn_end reply files of these entries. */
  entryFiles(id: string, seqs: number[]): ReturnType<typeof entryFiles>;
  replyFile(id: string, n: number): ReturnType<typeof readReplyFile>;
  /** Each Question's source entries and materials, and each Task's evidence. */
  questionReferences(id: string): ReturnType<typeof questionReferences>;
  taskEvidence(id: string): ReturnType<typeof taskEvidence>;
  /** Every coordinator, newest first. */
  list(): CoordinatorRow[];
  /** One coordinator whole (its Status, its Router's state, why and since when); null if none. */
  get(coordinatorId: string): CoordinatorRow | null;
  /** The Thread by seq, a page at a time, each entry with its batch. */
  thread(coordinatorId: string, page?: ThreadPage): EntryRow[];
  /** A batch and its attempts; null if none. */
  batch(coordinatorId: string, n: number): BatchView | null;
  /** The latest count batches, oldest first, with their attempts. */
  recentBatches(coordinatorId: string, count: number): BatchView[];
  /** The title and the Status's three parts; null if no such coordinator. */
  status(coordinatorId: string): StatusRead | null;
  /** Every Decision, oldest first. */
  decisions(coordinatorId: string): DecisionRow[];
  /** Pending reminders, earliest due first. */
  reminders(id: string): ReturnType<typeof readReminders>;
  /**
   * Told the id of a coordinator after a change to it is committed (for screens to read again); once
   * for many writes. Not a record: one can be missed, and one can come with nothing changed. Returns a
   * function to stop listening.
   */
  onChange(listener: (coordinatorId: string) => void): () => void;
  /**
   * The user's words; the entry's seq, whom they went to its to. For the Router, unless to names a Worker
   * or they start with an @name that is one (coordinator-interactions.md「直通」); via session: said in that
   * Worker's own session, private only during takeover. Refused (CoordinatorsError): invalid_message (via or
   * reactivate without to), worker_not_found (to names none), worker_archived,
   * worker_settling; nothing is recorded then. With attachments they are held until
   * the files are on the device; tx: the host's transaction that moved their bytes.
   */
  say(coordinatorId: string, text: string, options?: SayOptions): number;
  /**
   * Cancels the user's words at seq, which neither the Router nor the Worker was given yet; the seq back.
   * Cancelled already: nothing changes. Refused (CoordinatorsError): message_not_found (none, or not the
   * user's words), message_already_sent, message_not_sent (dropped for another reason), coordinator_ended.
   */
  cancelMessage(id: string, seq: number, scope?: CoordinatorTransaction): number;
  /**
   * Ends takeover, optionally asking the Worker for a summary. Returns the reference
   * entry's seq. Refused (CoordinatorsError): worker_not_found, nothing_to_hand_back, worker_settling.
   */
  handBack(id: string, name: string, summary: boolean): number;
  takeOver(id: string, name: string): number;
  /** Stops and archives this Worker on behalf of the user. Returns the seq of the event waking the Router. */
  archiveWorker(id: string, name: string): number;
  /**
   * The user interrupts the Worker's turn: the command goes out, a record for the Router's reference (its seq
   * returned), nobody woken. Refused (CoordinatorsError): worker_not_working when there is no turn (only
   * background tasks, not working, archived; the message says which), worker_not_found.
   */
  interruptWorker(id: string, name: string): number;
  /** Retries the Router's batch (stopped or waiting only): in the same session, or a new one. */
  retryRouter(coordinatorId: string): { via: AttemptVia };
  /**
   * The user asks for a new session of a Worker with full context: it happens at its next input while it is free. Refused
   * (CoordinatorsError): switch_refused when it lacks full context or is archived, worker_not_found.
   */
  setWorkerDisplay(id: string, name: string, display: WorkerDisplay): void;
  switchWorkerSession(id: string, name: string, by: string): void;
  /** Switch for a Router message or @name now. Direct talk and its hand back ignore 'tokens'. */
  nextInputSwitch(id: string, name: string): SwitchReason | null;
  /**
   * The user asks for a new session of the Router (10a): now when it is stopped (a retry in a new session),
   * none when it never had one, next otherwise (when something is sent to it next, it being free).
   */
  switchRouterModel(id: string, input: RouterModelInput, by: string): Promise<{ switched: RouterSwitched }>;
  switchRouterSession(id: string, by: string): { switched: RouterSwitched };
  routerContextLimit(row: Pick<CoordinatorRow, 'preference'>, overrideTokens: number | null): ReturnType<typeof routerContextLimit>;
  setRouterSwitchThreshold(id: string, input: RouterThresholdInput): void;
  callTool(caller: ToolCaller, name: string, args: unknown): ToolResult;
  /** callTool for a tool that may wait (submit_artifact); the same as callTool for any other. */
  callToolAsync(caller: ToolCaller, name: string, args: unknown): Promise<ToolResult>;
  /** The Router's tools as an MCP server lists them: name, description, the arguments' JSON Schema. */
  routerTools(): RouterToolInfo[];
  tasks(id: string): ReturnType<typeof readTasks>;
  flags(id: string): ReturnType<typeof readFlags>;
  workers(id: string, archived?: boolean): ReturnType<typeof readWorkers>;
  worker(id: string, name: string): ReturnType<typeof readWorker>;
  ownerOfSession(sid: string): ReturnType<typeof ownerOfSession>;
  toolsFor(caller: ToolCaller): RouterToolInfo[];
  resolveCaller(id: string, path: CallerPath, sessionId: string): ReturnType<typeof resolveCaller>;
  mcp(id: string, path: CallerPath, sessionId: string, body: unknown): ReturnType<typeof mcp>;
  /**
   * The notices for the host to deliver (11b, kb/plans/coordinator/http-and-push.md「通知」): those not settled,
   * oldest first; whether one still holds at now; settling one (false when it was already); deleting those
   * settled before the cutoff but a Coordinator's latest (returns which; `also` deletes the host's rows of
   * them in the same transaction).
   */
  notices: {
    open(): NoticeRow[];
    check(coordinatorId: string, id: number, now: Date): NoticeCheck;
    settle(coordinatorId: string, id: number, as: NoticeSettlement, at: Date): boolean;
    purge(cutoff: Date, also?: (tx: Tx, gone: PurgedNotice[]) => void): PurgedNotice[];
  };
  /** At start: a look at every open coordinator. */
  recover(): void;
  /** Every few seconds: looks again where something may have been missed. */
  tick(now?: Date): void;
  /** No look and no event any more (a server stopping, a test's restart). */
  close(): void;
}

export function createCoordinators(host: CoordinatorsHost, options: CoordinatorsOptions = {}): Coordinators {
  const ctx = makeCtx(host) as Ctx;
  const listeners = new Set<(coordinatorId: string) => void>();
  const changed = (coordinatorId: string) => {
    for (const listener of listeners)
      try {
        listener(coordinatorId);
      } catch (error) {
        ctx.log.error('a change listener failed', { coordinatorId, error: String(error) });
      }
  };
  ctx.clocks = options.clocks ?? CLOCKS;
  const kicks = makeKick(ctx, (coordinatorId) => pump(ctx, coordinatorId), changed);
  ctx.kick = (id) => ctx.afterCommit(() => kicks.kick(id));
  ctx.changed = (id) => ctx.afterCommit(() => kicks.changed(id));
  const reports = createReports(ctx);
  let harness: Harness | undefined;
  if (options.router)
    ctx.router = options.router({
      db: host.db,
      now: ctx.now,
      reports,
      afterCommit: (effect) => ctx.afterCommit(effect),
    });
  else if (host.sessions) ctx.router = harness = createHarness(ctx, reports, host.sessions);
  else throw new Error('a coordinator needs the sessions package or another run of its Router');
  const sessionFiles = host.sessions;
  ctx.files =
    options.deviceFiles ??
    (sessionFiles
      ? {
          deliverFiles: (deviceId, scope, files) => sessionFiles.deliverFiles(deviceId, scope, files),
          statFile: (deviceId, path, opts) => sessionFiles.statFile(deviceId, path, opts),
          readFile: (deviceId, path, opts) => sessionFiles.readFile(deviceId, path, opts),
        }
      : ctx.files);
  const work = workTools(ctx);
  for (const tool of [...routerTools(ctx), ...recapTools, ...overviewTools(ctx), ...work, ...preferenceTools(ctx)])
    ctx.tools.set(tool.name, tool);
  for (const tool of [
    workerNoteTool(ctx),
    workerMessageTool(ctx),
    notifyRouterTool(ctx),
    artifactTool(ctx),
    ...routerTools(ctx, true).filter((t) => !t.sideEffect),
    ...work.filter((t) => ['create_task', 'drop_task'].includes(t.name)),
  ])
    ctx.workerTools.set(tool.name, tool);
  for (const tool of [...ctx.workerTools.values(), ...routerTools(ctx, true, true).filter((t) => !t.sideEffect)])
    ctx.fullContextTools.set(tool.name, tool);
  for (const { tool, for: audience } of options.tools ?? []) {
    if (audience !== 'workers') ctx.tools.set(tool.name, tool);
    if (audience !== 'router') {
      ctx.workerTools.set(tool.name, tool);
      ctx.fullContextTools.set(tool.name, tool);
    }
  }
  const sessions = host.sessions;
  const unsubscribe = sessions?.onEvent(OWNER, (event) => onSessionEvent(ctx, sessions, harness, event));
  return {
    async preparePreference(target, provider, start) {
      return startPreference(await inspectPreference(ctx, target, provider), provider, start);
    },
    previewPreference: (target, catalog) => previewPreference(ctx, target, catalog),
    async reloadPreference(id) {
      const row = coordinatorRow(ctx.db, id);
      if (!row) throw new CoordinatorsError('not_found', 'Coordinator 不存在');
      if (row.status !== 'open') throw new PreferenceError('ended', '这个 Coordinator 已经结束');
      const data = await inspectPreference(ctx, row, row.defaults.router.provider);
      return ctx.db.transaction((tx) => changePreference(ctx, tx, id, data).dropped);
    },
    create: (input, scope) => create(ctx, input, scope),
    list: () => listCoordinators(host.db),
    get: (coordinatorId) => getCoordinator(host.db, coordinatorId),
    thread: (coordinatorId, page) => readThread(host.db, coordinatorId, page),
    batch: (coordinatorId, n) => readBatch(host.db, coordinatorId, n),
    recentBatches: (coordinatorId, count) => recentBatches(host.db, coordinatorId, count),
    status: (coordinatorId) => readStatus(host.db, coordinatorId),
    decisions: (coordinatorId) => readDecisions(host.db, coordinatorId),
    reminders: (id) => readReminders(host.db, id),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    question: (id, n) => questionRow(ctx.db, id, n),
    questions: (id) => questions(ctx.db, id),
    answerGroup: (id, group, items, by, note) => answerGroup(ctx, id, group, items, by, note),
    markActive: (id, user, at) => markActive(ctx.db, id, user, at),
    markRead: (id, user, seq) => markRead(ctx.db, id, user, seq, ctx.now()),
    readMarks(user, id) {
      const rows = ctx.db
        .select()
        .from(crdReadMarks)
        .where(and(eq(crdReadMarks.user, user), id === undefined ? undefined : eq(crdReadMarks.coordinatorId, id)))
        .all();
      return new Map(rows.map((row) => [row.coordinatorId, row.seq]));
    },
    rename: (id, title) => rename(ctx, id, title),
    end: (id, cause, scope) => end(ctx, id, cause, scope),
    reopen: (id, scope) => reopen(ctx, id, scope),
    blocks: (id, ns) => readBlocks(ctx.db, id, ns),
    tasksWithNotes: (id) => tasksWithNotes(ctx.db, id),
    workerMessage: (id, name) => workerMessage(ctx.db, id, name),
    entry: (id, seq) => readEntry(ctx.db, id, seq),
    overviewCard: (id) => overviewCard(ctx.db, id),
    workReport: (id) => workReport(ctx.db, id, ctx.now()),
    recap: (id) => recapChoices(ctx.db, id),
    threadState: (id) => threadState(ctx.db, id),
    threadPage: (id, page) => readThreadPage(ctx.db, id, page),
    blockPlacement: (id, n) => blockPlacement(ctx.db, id, n),
    artifactByFile: (id, fileId) => artifactByFile(ctx.db, id, fileId),
    artifacts: (id) => readArtifacts(ctx.db, id),
    entryFiles: (id, seqs) => entryFiles(ctx.db, id, seqs),
    replyFile: (id, n) => readReplyFile(ctx.db, id, n),
    questionReferences: (id) => questionReferences(ctx.db, id),
    taskEvidence: (id) => taskEvidence(ctx.db, id),
    say: (coordinatorId, text, options) => say(ctx, coordinatorId, text, options),
    handBack: (id, name, summary) => handBack(ctx, id, name, summary),
    takeOver: (id, name) => takeOver(ctx, id, name),
    archiveWorker: (id, name) => archiveWorker(ctx, id, name),
    interruptWorker: (id, name) => interruptWorker(ctx, id, name),
    cancelMessage: (id, seq, scope) => cancelMessage(ctx, id, seq, scope),
    retryRouter: (coordinatorId) => retryRouter(ctx, coordinatorId),
    setWorkerDisplay: (id, name, display) => setWorkerDisplay(ctx, id, name, display),
    switchWorkerSession: (id, name, by) => switchWorkerSession(ctx, id, name, by),
    nextInputSwitch: (id, name) => nextInputSwitch(ctx, ctx.db, id, name),
    async switchRouterModel(id, input, by) {
      if ('model' in input) return switchRouterModel(ctx, id, input, by);
      const row = coordinatorRow(ctx.db, id);
      if (!row) throw new CoordinatorsError('not_found', 'Coordinator 不存在');
      if (row.status !== 'open') throw new PreferenceError('ended', '这个 Coordinator 已经结束');
      return switchRouterModel(ctx, id, input, by, await inspectPreference(ctx, row, row.defaults.router.provider));
    },
    switchRouterSession: (id, by) => switchRouterSession(ctx, id, by),
    routerContextLimit: (row, override) => routerContextLimit(ctx, row, override),
    setRouterSwitchThreshold: (id, input) => setRouterSwitchThreshold(ctx, id, input),
    callTool: (caller, name, args) => callTool(ctx, caller, name, args),
    callToolAsync: (caller, name, args) => callToolAsync(ctx, caller, name, args),
    routerTools: () => [...ctx.tools.values()].map(toolInfo),
    tasks: (id) => readTasks(ctx.db, id),
    flags: (id) => readFlags(ctx.db, id),
    workers: (id, archived) => readWorkers(ctx, ctx.db, id, archived),
    worker: (id, name) => readWorker(ctx, ctx.db, id, name),
    ownerOfSession: (sid) => ownerOfSession(ctx.db, sid),
    toolsFor(caller) {
      const who = resolveCaller(ctx, ctx.db, caller.coordinatorId, caller.sessionId);
      return who.ok
        ? toolsFor(ctx, who.worker, caller, coordinatorRow(ctx.db, caller.coordinatorId)).map(toolInfo)
        : [];
    },
    resolveCaller: (id, path, sid) => resolveCaller(ctx, ctx.db, id, sid, path),
    mcp: (id, path, sid, body) => mcp(ctx, id, path, sid, body),
    notices: {
      open: () => openNotices(host.db),
      check: (coordinatorId, id, now) => checkNotice(host.db, coordinatorId, id, now, ctx.limits),
      settle: (coordinatorId, id, as, at) => settleNotices(host.db, coordinatorId, id, as, at),
      purge: (cutoff, also) => purgeNotices(host.db, cutoff, also),
    },
    recover() {
      for (const { id } of host.db
        .select({ id: crdCoordinators.id })
        .from(crdCoordinators)
        .where(eq(crdCoordinators.status, 'open'))
        .all())
        ctx.kick(id);
      scheduleDeliveries(ctx);
      scheduleReplyFiles(ctx);
    },
    tick: (now) => tick(ctx, now),
    close() {
      ctx.closed = true;
      listeners.clear();
      unsubscribe?.();
      harness?.close();
    },
  };
}
