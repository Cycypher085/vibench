import { isBlank, notifyRouterText, openRoleHelp } from '@vibench/prompts';
import { featureOn } from '../features.ts';
import { appendEntry } from '../control/thread.ts';
import { ENTRY_ID, entrySeq, isEntryId } from '../entry-id.ts';
import { askQuestions, cancelQuestion, openWorkerQuestionIds } from '../components/questions.ts';
import { hasWaitingInputs } from '../entries.ts';
import { recordWorkerInput } from '../store.ts';
import { peerText, workerPeerMessage } from '@vibench/prompts';
import { currentSession, sendToWorker, workerRow } from '../workers/sessions.ts';
import { refuse } from '../refusal.ts';
import { z } from 'zod';
import {
  openQuestionReminder,
  workToolsText,
  workParam,
  taskNoteRecorded,
  workerOpened,
  workerMessaged,
  workResult,
  workerMessage,
  workerInterrupted,
} from '@vibench/prompts';
import { addWorkerNote, createTask, dropTask, setTaskStatus } from '../components/tasks.ts';
import { openFlag, updateFlag } from '../components/flags.ts';
import { openWorker, messageWorker, archiveWorker, interruptWorker } from '../workers/registry.ts';
import { workerComposer } from '../composer/first-input.ts';
import type { Ctx } from '../context.ts';
import { missingIds } from '../components/decisions.ts';
import { reject, type ToolDef } from './table.ts';
const task = z.string().regex(/^T[1-9]\d*$/);
const num = (s: string) => Number(s.slice(1));
const optionalNum = (s: string | undefined) => (s === undefined ? undefined : num(s));
const taskId = (n: number) => 'T' + n;
function tool<S extends z.ZodRawShape>(
  name: keyof typeof workToolsText,
  shape: S,
  handler: ToolDef<z.infer<z.ZodObject<S>>>['handler'],
): ToolDef {
  const described = Object.fromEntries(
    Object.entries(shape).map(([key, value]) => [
      key,
      (value as z.ZodType).describe(workParam[name === 'message_worker' && key === 'task' ? 'messageTask' : key]!),
    ]),
  ) as unknown as S;
  const def = {
    name,
    description: workToolsText[name],
    args: z.object(described),
    sideEffect: true,
    handler,
  } as ToolDef;
  if (name === 'open_worker')
    def.describe = ({ preference }) =>
      preference
        ? {
            ...def,
            args: z.object({ ...described, role: z.string().optional().describe(openRoleHelp(preference.roles)) }),
          }
        : def;
  return def;
}
export function workerMessageTool(ctx: Ctx): ToolDef<{ name: string; message: string }> {
  return {
    name: 'message_worker',
    description: peerText.description,
    args: z.strictObject({
      name: z.string().describe(peerText.name),
      message: z
        .string()
        .refine((text) => !isBlank(text), notifyRouterText.blank)
        .describe(peerText.message),
    }),
    sideEffect: true,
    silentWorkerWrite: true,
    for: (_, coordinator) => featureOn(coordinator, 'worker_messages'),
    handler(tx, { caller, worker, turn }, { name, message }) {
      const id = caller.coordinatorId;
      const from = worker!.name;
      const target = workerRow(tx, id, name);
      const refused = (reason: Parameters<typeof peerText.refused>[1]) => ({
        committedRefusal: peerText.refused(name, reason),
      });
      if (name === from) return refused('self');
      if (!target) return refused('missing');
      if (target.status === 'archived') return refused('archived');
      if (!currentSession(tx, id, name)) return refused('session');
      if (target.takenOverAt) return refused('taken');
      if (hasWaitingInputs(tx, id, name)) return refused('waiting');
      // Send before appending so a refusal retains failure observations but no message or settling link.
      const sent = sendToWorker(ctx, tx, id, name, workerPeerMessage(from, message), { origin: 'coordinator_worker' });
      if ('refusal' in sent) return refused(sent.refusal.kind);
      const seq = appendEntry(ctx, tx, id, {
        at: ctx.now(),
        kind: 'worker.message',
        from,
        to: name,
        expects: 'info',
        links: [from, name],
        content: { text: message },
        sessionId: caller.sessionId,
        turn,
        byBatch: null,
        byAttempt: null,
        source: null,
      });
      recordWorkerInput(tx, id, seq, sent.sessionId, sent.inputId);
      return { text: peerText.queued(name) };
    },
  };
}

export function notifyRouterTool(ctx: Ctx): ToolDef<{ message: string }> {
  return {
    name: 'notify_router',
    description: notifyRouterText.description(true),
    describe(coordinator) {
      return { ...this, description: notifyRouterText.description(featureOn(coordinator, 'worker_messages')) };
    },
    args: z.strictObject({
      message: z
        .string()
        .refine((text) => !isBlank(text), notifyRouterText.blank)
        .describe(notifyRouterText.message),
    }),
    sideEffect: true,
    silentWorkerWrite: true,
    for: (_, coordinator) => featureOn(coordinator, 'notify_router'),
    handler(tx, { caller, worker, turn }, { message }) {
      const name = worker!.name;
      appendEntry(ctx, tx, caller.coordinatorId, {
        at: ctx.now(),
        kind: 'worker.message',
        from: name,
        to: 'router',
        expects: 'act',
        links: [name],
        content: { text: message },
        sessionId: caller.sessionId,
        turn,
        byBatch: null,
        byAttempt: null,
        source: null,
      });
      return { text: notifyRouterText.recorded };
    },
  };
}

export function workerNoteTool(ctx: Ctx): ToolDef {
  return {
    ...tool('add_task_note', { task, note: z.string() }, (tx, { caller, worker }, a) => {
      addWorkerNote(tx, caller.coordinatorId, num(a.task), worker!.name, a.note, ctx.now());
      ctx.changed(caller.coordinatorId);
      return { text: taskNoteRecorded };
    }),
    silentWorkerWrite: true,
  };
}
export function workTools(ctx: Ctx): ToolDef[] {
  const string = z.string(),
    opt = string.optional();
  const question = z.object({
    question: string.describe(workParam.question!),
    impact: string.describe(workParam.impact!),
    options: z.array(z.object({ name: string, description: opt })).describe(workParam.options!),
    recommend: string.describe(workParam.recommend!),
  });
  const taskWrite = (def: ToolDef): ToolDef => ({ ...def, taskWrite: true });
  return [
    tool('ask_user', { questions: z.array(question).min(1).max(4), for_worker: opt }, (tx, { caller, seq }, a) => {
      const id = caller.coordinatorId;
      if (a.for_worker !== undefined) {
        const worker = workerRow(tx, id, a.for_worker);
        if (!worker) refuse({ kind: 'unknown_worker' });
        if (worker.status !== 'active') refuse({ kind: 'archived_worker' });
      }
      const refs = askQuestions(tx, id, a.questions, a.for_worker ?? null, seq, ctx.now(), (db, sid, item) =>
        ctx.router.inputDelivered(db, sid, item),
      );
      return { text: refs.join(', '), links: refs };
    }),
    tool('cancel_question', { id: z.string().regex(/^Q[1-9]\d*$/), reason: string }, (tx, { caller }, a) => {
      cancelQuestion(tx, caller.coordinatorId, num(a.id), a.reason, ctx.now());
      return { text: a.id, links: [a.id] };
    }),
    tool(
      'open_worker',
      {
        name: string,
        message: string,
        role: z.string().optional(),
        task: task.optional(),
        cwd: opt,
        agent: z.enum(['claude', 'codex', 'agy']).optional(),
        provider: z.enum(['subscription', 'api']).optional(),
        model: opt,
        effort: opt,
        can_write_tasks: z.boolean().optional(),
      },
      (tx, { caller, seq }, a) => {
        const id = caller.coordinatorId;
        const { worker } = openWorker(
          ctx,
          tx,
          id,
          { ...a, task: optionalNum(a.task), canWriteTasks: a.can_write_tasks },
          seq,
          workerComposer(tx, id, ctx.host),
        );
        return {
          text: workerOpened(a.name, worker.readOnly && worker.agent !== 'claude' ? worker.agent : undefined),
          links: [a.name, ...(a.task ? [a.task] : [])],
        };
      },
    ),
    tool('message_worker', { name: string, message: string, task: task.optional() }, (tx, { caller, seq }, a) => {
      const result = messageWorker(
        ctx,
        tx,
        caller.coordinatorId,
        { ...a, task: optionalNum(a.task) },
        seq,
        workerMessage,
      );
      if ('refusal' in result) return { committedRefusal: result.refusal };
      return { text: workerMessaged(a.name, result.working), links: [a.name, ...(a.task ? [a.task] : [])] };
    }),
    // No turn to interrupt: a committed refusal, a call refused like any other (not among a retry's done calls).
    tool('interrupt_worker', { name: string }, (tx, { caller }, a) => {
      const outcome = interruptWorker(ctx.host, tx, caller.coordinatorId, a.name);
      if (outcome === 'turn') return { text: workerInterrupted(a.name), links: [a.name] };
      return {
        committedRefusal: { kind: outcome === 'background_only' ? 'worker_background_only' : 'worker_not_working' },
      };
    }),
    tool('archive_worker', { name: string }, (tx, { caller }, a) => {
      const tasks = archiveWorker(ctx.host, tx, caller.coordinatorId, a.name).map(taskId);
      const refs = openWorkerQuestionIds(tx, caller.coordinatorId, a.name);
      return { text: workResult('archived', tasks) + openQuestionReminder(refs), links: [a.name, ...tasks, ...refs] };
    }),
    taskWrite(
      tool(
        'create_task',
        { title: string, content: string, parent: task.optional(), depends_on: z.array(task).optional() },
        (tx, { caller, seq, worker }, a) => {
          const row = createTask(tx, caller.coordinatorId, {
            ...a,
            parent: optionalNum(a.parent),
            dependsOn: a.depends_on?.map(num),
            entry: seq,
            at: ctx.now(),
            by: worker?.name ?? 'router',
          });
          return { text: taskId(row.n), links: [taskId(row.n)] };
        },
      ),
    ),
    taskWrite(
      tool('drop_task', { id: task, reason: opt }, (tx, { caller }, a) => {
        const dropped = dropTask(tx, caller.coordinatorId, num(a.id), a.reason ?? null, ctx.now());
        return {
          text: workResult(
            'dropped',
            dropped.map((t) => [taskId(t.n), ...t.workers].join(' ')),
          ),
          links: dropped.map((t) => taskId(t.n)),
        };
      }),
    ),
    tool(
      'set_task_status',
      {
        id: task,
        status: z.enum(['submitted', 'done']).optional(),
        note: opt,
        approval_entry: z.string().regex(ENTRY_ID).refine(isEntryId).optional(),
      },
      (tx, { caller }, a) => {
        const ready = setTaskStatus(
          tx,
          caller.coordinatorId,
          num(a.id),
          { status: a.status, note: a.note, approvalEntry: entrySeq(a.approval_entry ?? '') },
          ctx.now(),
        ).map(taskId);
        return { text: workResult('ready', ready), links: [a.id, ...ready] };
      },
    ),
    tool(
      'open_flag',
      { title: string, impact: string, blocking: z.boolean(), state: opt, links: z.array(string).optional() },
      (tx, { caller, seq }, a) => {
        const entryRefs = (a.links ?? []).filter(isEntryId);
        const missing = missingIds(tx, caller.coordinatorId, entryRefs);
        if (missing.length) reject({ kind: 'not_found', ids: missing });
        const flag = openFlag(tx, caller.coordinatorId, { ...a, at: ctx.now(), entry: seq });
        const id = 'F' + flag.n;
        return { text: id, links: [id] };
      },
    ),
    tool(
      'update_flag',
      {
        id: z.string().regex(/^F[1-9]\d*$/),
        impact: opt,
        blocking: z.boolean().optional(),
        state: opt,
        status: z.literal('closed').optional(),
      },
      (tx, { caller, seq }, a) => {
        const { id, ...patch } = a;
        updateFlag(tx, caller.coordinatorId, num(id), patch, ctx.now(), seq);
        return { text: id, links: [id] };
      },
    ),
  ];
}
