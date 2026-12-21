import { parseArtifactId, withArtifactIds } from '../components/artifacts.ts';
import { ENTRY_ID, entryId, entrySeq, isEntryId } from '../entry-id.ts';
import { boardStatus, listBoard, boardRecord } from '../board.ts';
import { readOverview } from '../components/overview-card.ts';
import { latestRecap } from '../components/recap.ts';
import { readToolText } from '@vibench/prompts';
import type { WorkerRow } from '../schema.ts';
import { ne } from 'drizzle-orm';
import { and, desc, eq, lt } from 'drizzle-orm';
import {
  composeDecisionRecorded,
  composeRouterList,
  composeStatusWritten,
  isBlank,
  reminderCancelledText,
  reminderSetText,
  reminderTextError,
  ROUTER_TOOL_TEXT,
  taskNoteReadOption,
  type RouterToolName,
} from '@vibench/prompts';
import { z } from 'zod';
import {
  allDecisions,
  answerLinks,
  decisionId,
  decisionRow,
  missingIds,
  recordDecision,
} from '../components/decisions.ts';
import { REMINDER_ID, reminderId, reminderRow } from '../components/reminders.ts';
import { writeStatus } from '../components/status.ts';
import { entryLine } from '../composer/batch.ts';
import { type Composed, composeDecisionRecord, composeEntryRecord, decisionLine } from '../composer/tools.ts';
import { type Ctx, coordinatorRow } from '../context.ts';
import type { Tx } from '../host.ts';
import { type CoordinatorRow, crdEntries, type EntryRow } from '../schema.ts';
import { insertReminder, settleReminder } from '../store.ts';
import { reject, type ToolDef } from './table.ts';
import { hiddenFromRouter, visibleToRouter } from '../entries.ts';

// The Router's Status, Decision and reading tools (phase 5), plus its reminder tools (10b).

const describe = <T extends z.ZodType>(schema: T, tool: RouterToolName, param: string): T =>
  schema.describe((ROUTER_TOOL_TEXT[tool].params as Record<string, string>)[param] ?? '');

const recordLink = z
  .string()
  .regex(withArtifactIds(/(?:E:|[DQ])[1-9]\d*/))
  .refine((id) => (id.startsWith('A') ? !!parseArtifactId(id) : !id.startsWith('E:') || isEntryId(id)));

/** list's entries: 20 unless told, never more than 100. */
const LIST_DEFAULT = 20;
const LIST_MAX = 100;

function isReminderEntry(entry: EntryRow): boolean {
  if (entry.kind === 'system.event') return entry.content.event === 'reminder_due';
  return (
    entry.kind === 'router.call' &&
    (entry.content.tool === 'set_reminder' ||
      entry.content.tool === 'cancel_reminder' ||
      entry.links.some((id) => REMINDER_ID.test(id)))
  );
}

/** One entry (E:129) or Decision (D12), composed for the Router; undefined when there is none. */
function readRecord(
  ctx: Ctx,
  tx: Tx,
  coordinatorId: string,
  id: string,
  worker: WorkerRow | null,
  allNotes: boolean,
): Composed | undefined {
  if (id === '/overview') return worker ? undefined : readOverview(tx, coordinatorId);
  if (id === '/recap') return worker ? undefined : latestRecap(tx, coordinatorId);
  const seq = entrySeq(id);
  const limit = worker ? Infinity : ctx.limits.truncate;
  if (seq === undefined && !/^D[1-9]\d*$/.test(id)) return boardRecord(ctx, tx, coordinatorId, id, limit, allNotes);
  if (seq === undefined) {
    const decision = decisionRow(tx, coordinatorId, Number(id.slice(1)));
    return decision && composeDecisionRecord(tx, decision, limit);
  }
  const entry = tx
    .select()
    .from(crdEntries)
    .where(and(eq(crdEntries.coordinatorId, coordinatorId), eq(crdEntries.seq, seq)))
    .get();
  // The words said in a Worker's session and the turns only they caused: no such entry for the tools.
  return entry &&
    entry.kind !== 'worker.call' &&
    !hiddenFromRouter(entry) &&
    (!worker || (worker.fullContext && !isReminderEntry(entry)))
    ? composeEntryRecord(tx, entry, limit, worker ? 'worker' : 'router')
    : undefined;
}

function coordinatorOf(tx: Tx, coordinatorId: string): CoordinatorRow {
  const coordinator = coordinatorRow(tx, coordinatorId);
  if (!coordinator) throw new Error(`no coordinator ${coordinatorId}`);
  return coordinator;
}

export function routerTools(ctx: Ctx, worker = false, fullContext = false): ToolDef[] {
  const words = readToolText(worker, fullContext);
  const statusArgs = z.object({
    goal: describe(z.string().min(1), 'write_status', 'goal').optional(),
    summary: describe(z.string().min(1), 'write_status', 'summary').optional(),
    next: describe(z.string().min(1), 'write_status', 'next').optional(),
    title: describe(z.string().min(1), 'write_status', 'title').optional(),
  });
  const writeStatusTool: ToolDef<z.infer<typeof statusArgs>> = {
    name: 'write_status',
    description: ROUTER_TOOL_TEXT.write_status.description,
    args: statusArgs,
    sideEffect: true,
    handler(tx, context, args) {
      const coordinator = coordinatorOf(tx, context.caller.coordinatorId);
      const written = writeStatus(tx, coordinator, args, ctx.now());
      if (!written.ok) {
        if (written.rejected === 'first') reject({ kind: 'status_first', missing: written.missing });
        reject({ kind: written.rejected === 'title' ? 'status_title' : 'status_nothing' });
      }
      const titled = coordinator.statusUpdatedAt === null && written.userTitle === null;
      return {
        text: composeStatusWritten({
          parts: titled ? [...written.parts, 'title'] : written.parts,
          userTitle: written.userTitle,
        }),
      };
    },
  };

  const decisionArgs = z.object({
    chose: describe(z.string().min(1), 'record_decision', 'chose'),
    why: describe(z.string().min(1), 'record_decision', 'why'),
    links: describe(z.array(recordLink), 'record_decision', 'links').optional(),
  });
  const recordDecisionTool: ToolDef<z.infer<typeof decisionArgs>> = {
    name: 'record_decision',
    description: ROUTER_TOOL_TEXT.record_decision.description,
    args: decisionArgs,
    sideEffect: true,
    handler(tx, context, args) {
      const coordinatorId = context.caller.coordinatorId;
      const links = args.links ?? [];
      const missing = missingIds(tx, coordinatorId, links);
      if (missing.length) reject({ kind: 'not_found', ids: missing });
      // A Question keeps its answer; only an answer that changes or ends a Decision becomes one.
      const answers = answerLinks(tx, coordinatorId, links);
      if (answers.length && !links.some((id) => id.startsWith('D'))) reject({ kind: 'decision_answer', ids: answers });
      const decision = recordDecision(tx, coordinatorId, {
        chose: args.chose,
        why: args.why,
        links,
        entry: context.seq,
        at: ctx.now(),
      });
      const id = decisionId(decision.n);
      return { text: composeDecisionRecorded(id), links: [id] };
    },
  };

  const readStatusTool: ToolDef<Record<string, never>> = {
    name: 'read_status',
    description: words.status,
    args: z.object({}),
    sideEffect: false,
    handler(tx, context) {
      // The entries before this call: the call being made is not one to read about.
      const coordinator = coordinatorOf(tx, context.caller.coordinatorId);
      const status = boardStatus(ctx, tx, coordinator, worker, context.seq || undefined);
      return { text: status.text, links: status.ids };
    },
  };

  const listArgs = z.object({
    what: z
      .enum(
        worker
          ? ['tasks', 'flags', 'workers', 'decisions', 'questions', 'artifacts']
          : ['tasks', 'flags', 'workers', 'decisions', 'questions', 'artifacts', 'reminders', 'entries'],
      )
      .describe(words.what),
    archived: z.boolean().optional().describe(words.archived),
    before: describe(z.string().regex(ENTRY_ID).refine(isEntryId), 'list', 'before').optional(),
    limit: describe(z.number().int().min(1).max(LIST_MAX), 'list', 'limit').optional(),
  });
  const listTool: ToolDef<z.infer<typeof listArgs>> = {
    name: 'list',
    description: words.list,
    args: worker ? listArgs.omit({ before: true, limit: true }) : listArgs,
    sideEffect: false,
    handler(tx, context, args) {
      const coordinatorId = context.caller.coordinatorId;
      if (args.what === 'decisions') {
        const decisions = allDecisions(tx, coordinatorId);
        return {
          text: composeRouterList({ what: 'decisions', lines: decisions.map(decisionLine) }),
          links: decisions.map((decision) => decisionId(decision.n)),
        };
      }
      if (args.what !== 'entries') return listBoard(ctx, tx, coordinatorId, args.what, args.archived);
      // Before the given id, and in any case before this call: the call being made is not listed.
      const before = Math.min(entrySeq(args.before ?? '') ?? Number.POSITIVE_INFINITY, context.seq);
      const where = and(
        eq(crdEntries.coordinatorId, coordinatorId),
        lt(crdEntries.seq, before),
        ne(crdEntries.kind, 'worker.call'),
        visibleToRouter(),
      );
      const rows = tx
        .select()
        .from(crdEntries)
        .where(where)
        .orderBy(desc(crdEntries.seq))
        .limit((args.limit ?? LIST_DEFAULT) + 1)
        .all();
      const shown = rows.slice(0, args.limit ?? LIST_DEFAULT).reverse();
      const earlier = rows.length > shown.length && shown[0] ? entryId(shown[0].seq) : null;
      return {
        text: composeRouterList({ what: 'entries', lines: shown.map((entry) => entryLine(tx, entry)), earlier }),
        links: shown.map((entry) => entryId(entry.seq)),
      };
    },
  };

  const readArgs = z.object({
    id: z.string().min(1).describe(words.id),
    notes: z.literal('all').optional().describe(taskNoteReadOption),
  });
  const readTool: ToolDef<z.infer<typeof readArgs>> = {
    name: 'read',
    description: words.read,
    args: readArgs,
    sideEffect: false,
    handler(tx, context, args) {
      if (worker && REMINDER_ID.test(args.id)) reject({ kind: 'not_found', ids: [args.id] });
      const record = readRecord(ctx, tx, context.caller.coordinatorId, args.id, context.worker, args.notes === 'all');
      if (!record) reject({ kind: 'not_found', ids: [args.id] });
      return { text: record.text, links: record.ids };
    },
  };

  const tools = [writeStatusTool, recordDecisionTool, readStatusTool, listTool, readTool] as ToolDef[];
  if (worker) return tools;

  const setReminderArgs = z.object({
    after_minutes: describe(z.number().min(1).max(10080), 'set_reminder', 'after_minutes'),
    text: describe(
      z.string().refine((text) => !isBlank(text) && Array.from(text).length <= 500, reminderTextError),
      'set_reminder',
      'text',
    ),
  });
  const setReminderTool: ToolDef<z.infer<typeof setReminderArgs>> = {
    name: 'set_reminder',
    description: ROUTER_TOOL_TEXT.set_reminder.description,
    args: setReminderArgs,
    sideEffect: true,
    handler(tx, { caller }, args) {
      const createdAt = ctx.now();
      const dueAt = new Date(Date.parse(createdAt) + args.after_minutes * 60_000).toISOString();
      const n = insertReminder(tx, { coordinatorId: caller.coordinatorId, dueAt, text: args.text, createdAt });
      const id = reminderId(n);
      return { text: reminderSetText(id, dueAt), links: [id] };
    },
  };

  const cancelReminderArgs = z.object({ id: describe(z.string().regex(REMINDER_ID), 'cancel_reminder', 'id') });
  const cancelReminderTool: ToolDef<z.infer<typeof cancelReminderArgs>> = {
    name: 'cancel_reminder',
    description: ROUTER_TOOL_TEXT.cancel_reminder.description,
    args: cancelReminderArgs,
    sideEffect: true,
    handler(tx, { caller }, { id }) {
      const n = Number(id.slice(1));
      const coordinatorId = caller.coordinatorId;
      if (settleReminder(tx, coordinatorId, n, 'cancelled', ctx.now()))
        return { text: reminderCancelledText(id), links: [id] };

      const reminder = reminderRow(tx, coordinatorId, n);
      if (!reminder) reject({ kind: 'reminder_missing', id });
      reject({ kind: reminder.status === 'fired' ? 'reminder_fired' : 'reminder_cancelled', id });
    },
  };

  return [...tools, setReminderTool, cancelReminderTool] as ToolDef[];
}
