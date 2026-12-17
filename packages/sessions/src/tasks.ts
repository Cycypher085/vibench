import { and, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import type { BackgroundTaskDetail } from './types.ts';
import { listedTasks } from './adapters/claude/view.ts';
import { refreshBusy } from './busy.ts';
import { type Ctx, answered, iso, laneOf, sessionRow, updateSession } from './context.ts';
import { gate, reachable } from './gates.ts';
import type { Tx } from './host.ts';
import { queueInput } from './recovery.ts';
import { asking } from './requests.ts';
import { asEvents, asItems, asSessions, type BackgroundStop, type SessionRow } from './schema.ts';
import { insertItem } from './store.ts';

// The background tasks a main session's turn left running (issue-on-sessions.md 问题 2「回合结束后的后台任务」,
// moved from the server's background-watch.ts and agents/claude/background-tasks.ts). Only with policy.tasks: a
// task nobody waits for any more (an orphan) is stopped at once; the rest are waited for up to timeoutMs, counted
// from backgroundWaitSince, then the Agent is told (policy.tasks.message, the package's own words) and they are
// stopped; the session keeps the stop (backgroundStop) until its user's next input. Without (the Coordinator's
// sessions) the tasks are only observed. Codex has no task one could stop. The tick decides, the lane stops.

/** How many times an orphan is tried before it is waited for like any other task. */
const ORPHAN_STOP_ATTEMPTS = 3;
/** How long a task's line may be: its description's first line, cut. */
const LABEL_CHARS = 200;
/**
 * Where the stopped tasks go in the policy's message: the host writes the text with this in the place of the list's
 * lines (`- {tasks}`), and each task's line replaces it (the old module named them in the message).
 */
export const TASKS_PLACEHOLDER = '{tasks}';

type Json = Record<string, unknown>;

interface BackgroundTask {
  taskId: string;
  description: string;
  orphan: boolean;
}

/**
 * The background wait after an event (ingest.ts), as the server's ingest had it: it begins when a turn completes
 * with tasks running (its turn_end says backgroundPending), and again when tasks come back while the session is
 * idle after such a turn that has not settled (stopping an orphan wakes the sub agent it belonged to); it ends
 * with a turn or when no task runs. Only for a session whose policy has tasks.
 */
export function backgroundWait(
  tx: Tx,
  row: SessionRow,
  change: {
    ended: boolean;
    pending: boolean;
    turnActive: boolean;
    tasksBefore: number;
    tasksAfter: number;
    listed: boolean;
  },
  now: string,
): string | null {
  if (!row.policy.tasks || change.ended) return null;
  const begins = change.tasksAfter > 0 && !change.turnActive && change.pending;
  const resumes =
    !begins &&
    change.tasksAfter > 0 &&
    change.tasksBefore === 0 &&
    change.listed &&
    !change.turnActive &&
    row.backgroundWaitSince === null &&
    latestTurnPending(tx, row.id);
  if (begins || resumes) return now;
  return change.turnActive || change.tasksAfter === 0 ? null : row.backgroundWaitSince;
}

/** Whether the session's newest turn_end has not been settled: its turn completed with tasks still running. */
function latestTurnPending(tx: Tx, sessionId: string): boolean {
  const end = tx
    .select({ data: asItems.data })
    .from(asItems)
    .where(and(eq(asItems.sessionId, sessionId), eq(asItems.kind, 'turn_end')))
    .orderBy(desc(asItems.id))
    .limit(1)
    .get();
  return end?.data.kind === 'turn_end' && end.data.backgroundPending === true;
}

/**
 * tick: each session that waits for its tasks (running, idle after its turn, a wait begun, policy.tasks). One that
 * cannot be dealt with now (waiting for its usage limit, an interrupt or a compaction under way, its device not
 * reachable or Claude paused there, a request waiting for its user) has its wait moved on to now, so that it waits
 * the whole time again afterwards. Orphans go to the lane first; once the wait reached the limit, the Agent is told
 * and the lane stops the tasks after that.
 */
export function watchTasks(ctx: Ctx, tx: Tx, now: string): string[] {
  const rows = tx
    .select()
    .from(asSessions)
    .where(
      and(
        eq(asSessions.status, 'running'),
        eq(asSessions.agent, 'claude'),
        eq(asSessions.turnActive, false),
        gt(asSessions.backgroundTasks, 0),
        isNotNull(asSessions.backgroundWaitSince),
        // Being stopped or released, its process takes its tasks with it (review rl-p6-rev2 B5).
        eq(asSessions.stopRequested, false),
        isNull(asSessions.release),
      ),
    )
    .all();
  const touched: string[] = [];
  for (const row of rows) {
    const policy = row.policy.tasks;
    if (!policy) continue;
    if (held(ctx, tx, row)) {
      if (row.backgroundWaitSince !== now) updateSession(tx, row.id, { backgroundWaitSince: now }, now);
      continue;
    }
    const lane = laneOf(ctx, row.id);
    const tasks = backgroundTasksOf(tx, row.id);
    const orphans = tasks.filter(
      (task) => task.orphan && (lane.tasks.tried.get(task.taskId) ?? 0) < ORPHAN_STOP_ATTEMPTS,
    );
    if (orphans.length) {
      lane.tasks.orphans = stoppedTasks(orphans);
      touched.push(row.id);
      continue;
    }
    // No task with an id: nothing to stop.
    if (!tasks.length || Date.parse(now) - Date.parse(row.backgroundWaitSince!) < policy.timeoutMs) continue;
    const minutes = Math.max(1, Math.round(policy.timeoutMs / 60_000));
    const stop: BackgroundStop = { at: now, minutes, tasks: stoppedTasks(tasks) };
    // Told first, so that the stops' notices fall into the turn the message begins.
    const inputId = ctx.host.newUuid();
    const text = policy.message.text.replaceAll(TASKS_PLACEHOLDER, () => stop.tasks.map((task) => task.description).join('\n- '));
    const told = queueInput(tx, row.id, { text, origin: policy.message.origin, uuid: inputId }, now);
    // Its own words (review rl-p6-rev2 B6): never listed, and gone with the process that had the tasks.
    updateSession(tx, row.id, { backgroundStop: { ...stop, input: told }, backgroundWaitSince: null }, now);
    insertItem(
      tx,
      {
        sessionId: row.id,
        data: { kind: 'background_stopped', reason: 'timeout', minutes, tasks: stop.tasks },
        turn: row.turnCount + 1,
      },
      now,
    );
    refreshBusy(ctx, tx, row.id, now, 'input');
    lane.tasks.timeout = { inputId, taskIds: tasks.map((task) => task.taskId) };
    touched.push(row.id);
  }
  return touched;
}

/** The wait does not count now: the session cannot be dealt with, or waits for something else. */
function held(ctx: Ctx, tx: Tx, row: SessionRow): boolean {
  return (
    row.usage?.phase === 'waiting' ||
    row.interruptPending ||
    row.compacting !== null ||
    row.offline !== null ||
    gate(ctx, row) !== null ||
    // Only what its process holds (I32; review rl-p6-rev2 B4): a plan nobody's process waits on would hold it forever.
    asking(tx, row) > 0
  );
}

/**
 * The lane: the orphans go at once, each checked to be one still; a timeout's tasks once its message is no longer
 * queued or being sent (whatever became of it). An orphan's line is written once, when its first stop went
 * through; a stop that did not is only logged, and the next tick tries again.
 */
export function pumpTasks(ctx: Ctx, row: SessionRow): void {
  const lane = laneOf(ctx, row.id);
  const stops = lane.tasks;
  if (row.status !== 'running' || !reachable(ctx, row) || !ctx.host.runner.stopTask) return;
  // Nothing to watch any more (configure tasks null, review rl-p6-rev2 S5).
  if (!row.policy.tasks) {
    stops.orphans = [];
    stops.timeout = undefined;
    return;
  }
  if (gate(ctx, row) !== null) return;
  if (stops.orphans.length) {
    const orphans = stops.orphans;
    stops.orphans = [];
    for (const task of orphans) {
      if (!stillOrphan(ctx, row.id, task.taskId)) continue;
      stops.tried.set(task.taskId, (stops.tried.get(task.taskId) ?? 0) + 1);
      stopTask(ctx, row, task.taskId, (ok) => {
        if (!ok || stops.recorded.has(task.taskId)) return;
        stops.recorded.add(task.taskId);
        const now = iso(ctx.host.now());
        const created = ctx.host.db.transaction((tx) => {
          const current = sessionRow(tx, row.id);
          if (!current) return [];
          const data = { kind: 'background_stopped' as const, reason: 'orphan' as const, tasks: [task] };
          return [insertItem(tx, { sessionId: row.id, data, turn: current.turnCount + 1 }, now).id];
        });
        ctx.afterWrite(row.id, { created });
      });
    }
  }
  const timeout = stops.timeout;
  if (timeout && !onItsWay(ctx, row.id, timeout.inputId)) {
    stops.timeout = undefined;
    for (const taskId of timeout.taskIds) stopTask(ctx, row, taskId, () => {});
  }
}

function stopTask(ctx: Ctx, row: SessionRow, taskId: string, done: (ok: boolean) => void): void {
  answered(
    ctx,
    ctx.host.runner.stopTask!(row.deviceId, row.id, taskId).then((result) => {
      if (ctx.closed) return;
      if (!result.ok)
        ctx.log.warn('could not stop a background task', { sessionId: row.id, taskId, error: result.error.code });
      done(result.ok);
    }),
  );
}

function onItsWay(ctx: Ctx, sessionId: string, inputId: string): boolean {
  const input = ctx.host.db
    .select({ delivery: asItems.delivery })
    .from(asItems)
    .where(and(eq(asItems.sessionId, sessionId), eq(asItems.inputUuid, inputId)))
    .get();
  return input?.delivery === 'queued' || input?.delivery === 'sending';
}

/** Whether the task is still an orphan of the idle session, right before it is stopped. */
function stillOrphan(ctx: Ctx, sessionId: string, taskId: string): boolean {
  const row = sessionRow(ctx.host.db, sessionId);
  if (!row?.policy.tasks || row.status !== 'running' || row.turnActive || row.backgroundTasks === 0) return false;
  return backgroundTasksOf(ctx.host.db, sessionId).some((task) => task.taskId === taskId && task.orphan);
}

/** A list is a snapshot, not a delta. Preserve the original start across lists and raw-event expiry. */
export function taskDetails(tx: Tx, row: SessionRow, message: Json, at: string): BackgroundTaskDetail[] {
  const previous = new Map(row.backgroundTaskDetails.map((task) => [task.taskId, task]));
  return (listedTasks(message) ?? []).map((value) => {
    const task = isObject(value) ? value : {};
    const taskId = text(task.task_id) ?? '';
    const known = taskId ? previous.get(taskId) : undefined;
    const start = !known && taskId ? newestSystemMessage(tx, row.id, 'task_started', taskId) : undefined;
    const time = typeof task.start_time === 'number' ? new Date(task.start_time) : null;
    const startedAt =
      time && Number.isFinite(time.getTime()) ? time.toISOString() : (known?.startedAt ?? start?.at ?? at);
    const description = text(task.description) ?? known?.description ?? text(start?.message.description) ?? '';
    return {
      taskId,
      description: taskLabel({ taskId, description }),
      startedAt,
      timedOut: known?.timedOut ?? start?.message.is_backgrounded === false,
    };
  });
}

/** Each task as the line names it: its id, and its description's first line. */
function stoppedTasks(tasks: BackgroundTask[]): BackgroundStop['tasks'] {
  return tasks.map((task) => ({ taskId: task.taskId, description: taskLabel(task) }));
}

/** A command's description can be the whole command, a heredoc of kilobytes: its first line, cut; the id when it has none. */
function taskLabel(task: Pick<BackgroundTask, 'taskId' | 'description'>): string {
  const line = task.description
    .split('\n')
    .map((text) => text.trim())
    .find((text) => text !== '');
  if (!line) return task.taskId;
  return [...line].length > LABEL_CHARS ? `${[...line].slice(0, LABEL_CHARS - 1).join('')}…` : line;
}

/**
 * The session's background tasks as claude last listed them (the newest background_tasks_changed, without the
 * ambient ones), each with whether it is an orphan: a task a sub agent started (its task_started says
 * owned_by_subagent) whose result nobody waits for any more, because no task on the way from it up to the main
 * thread is still running. Whatever cannot be found on the way makes a task no orphan: it is rather left to the
 * time limit than stopped by mistake. Read from the device's as_events, only when asked.
 */
function backgroundTasksOf(tx: Tx, sessionId: string): BackgroundTask[] {
  const listed = newestSystemMessage(tx, sessionId, 'background_tasks_changed')?.message;
  if (!listed || !Array.isArray(listed.tasks)) return [];
  const tasks = listed.tasks.filter(
    (task): task is Json & { task_id: string } =>
      isObject(task) && task.ambient !== true && typeof task.task_id === 'string',
  );
  const starts = new Map(
    tasks.map((task) => [task.task_id, newestSystemMessage(tx, sessionId, 'task_started', task.task_id)?.message]),
  );
  const running = new Set(
    [...starts.values()].flatMap((start) => (typeof start?.tool_use_id === 'string' ? [start.tool_use_id] : [])),
  );
  return tasks.map((task) => {
    const start = starts.get(task.task_id);
    return {
      taskId: task.task_id,
      description: text(task.description) ?? text(start?.description) ?? '',
      orphan: isOrphan(tx, sessionId, start, running),
    };
  });
}

function isOrphan(tx: Tx, sessionId: string, start: Json | undefined, running: Set<string>): boolean {
  if (start?.owned_by_subagent !== true || typeof start.tool_use_id !== 'string') return false;
  const seen = new Set<string>();
  let call = start.tool_use_id;
  while (true) {
    const parent = parentCallOf(tx, sessionId, call);
    // Not found; or made in the main thread, which a sub agent's task is not.
    if (parent === undefined || (parent === null && seen.size === 0)) return false;
    if (parent === null) return true;
    if (running.has(parent) || seen.has(parent)) return false;
    seen.add(parent);
    call = parent;
  }
}

/** The sub agent call the message that made this tool call came from; null: the main thread; undefined: no such message. */
function parentCallOf(tx: Tx, sessionId: string, toolUseId: string): string | null | undefined {
  const rows = tx
    .select({ payload: asEvents.payload })
    .from(asEvents)
    .where(
      and(
        eq(asEvents.sessionId, sessionId),
        eq(asEvents.name, 'session.message'),
        isNull(asEvents.problem),
        sql`instr(${asEvents.payload}, ${JSON.stringify(toolUseId)}) > 0`,
        sql`json_extract(${asEvents.payload}, '$.message.type') = 'assistant'`,
      ),
    )
    .orderBy(asEvents.seq)
    .all();
  for (const { payload } of rows) {
    const message = payload.message;
    if (!isObject(message) || !isObject(message.message) || !Array.isArray(message.message.content)) continue;
    const made = message.message.content.some(
      (block) => isObject(block) && block.type === 'tool_use' && block.id === toolUseId,
    );
    if (!made) continue;
    return typeof message.parent_tool_use_id === 'string' ? message.parent_tool_use_id : null;
  }
  return undefined;
}

/** The newest system message of this subtype, of one task when taskId is given. */
function newestSystemMessage(
  tx: Tx,
  sessionId: string,
  subtype: string,
  taskId?: string,
): { message: Json; at: string } | undefined {
  const row = tx
    .select({ payload: asEvents.payload, at: asEvents.at })
    .from(asEvents)
    .where(
      and(
        eq(asEvents.sessionId, sessionId),
        eq(asEvents.name, 'session.message'),
        isNull(asEvents.problem),
        sql`instr(${asEvents.payload}, ${JSON.stringify(taskId ?? subtype)}) > 0`,
        sql`json_extract(${asEvents.payload}, '$.message.type') = 'system'`,
        sql`json_extract(${asEvents.payload}, '$.message.subtype') = ${subtype}`,
        ...(taskId === undefined ? [] : [sql`json_extract(${asEvents.payload}, '$.message.task_id') = ${taskId}`]),
      ),
    )
    .orderBy(desc(asEvents.seq))
    .limit(1)
    .get();
  return isObject(row?.payload.message) ? { message: row.payload.message, at: row.at } : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
