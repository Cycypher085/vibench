import { artifactId, displayArtifact } from '../components/artifacts.ts';
import { and, asc, eq } from 'drizzle-orm';
import { SESSION_IMAGES_MAX, type SessionImage } from '@vibench/protocol';
import { isNativeImage } from '@vibench/sessions';
import { visibleToRouter } from '../entries.ts';
import { localTime, previousRecap } from '../components/recap.ts';
import { overviewInstructions, recapInstructions } from '@vibench/prompts';
import { entryId, isEntryId } from '../entry-id.ts';
import { displayArgs } from './call-args.ts';
import {
  approvalReminder,
  composePrompt,
  composeRouterBatch,
  questionAnswersText,
  questionAnswersSummary,
  preferenceChanged,
  type PreferenceView,
  type ThreadEntry,
  workerTurnText,
  workerNotificationText,
  workerEventText,
  sessionSwitchedText,
  switchRequestedText,
  type SessionSwitched,
  type QuestionAnswerItem,
  type RouterBatchEntryHeader,
} from '@vibench/prompts';
import type { Tx } from '../host.ts';
import { attachmentRows } from '../components/attachments.ts';
import { assignedWorkerTasks, staleTaskApprovals } from '../components/tasks.ts';
import { crdEntries, crdReplyFiles, crdWorkers, type EntryRow } from '../schema.ts';
import type { Expects, QuestionAnswer, RouterCallContent } from '../types.ts';
import { clip, cut, firstSentence, LINE_LIMIT } from './truncate.ts';
import { backgroundInput, clockRecordText } from './clocks.ts';
import { directRecordText } from './direct.ts';

// The batch (kb/plans/coordinator/coordinator-loop.md「Composer」). The words are @vibench/prompts'; here
// the values are read out, the long ones cut, and the time and the tag suffix given.

/** The preferred tag suffix: six base-36 characters from the host's random number. */
export function batchSuffix(random: number): string {
  return Math.floor(random * 36 ** 6)
    .toString(36)
    .padStart(6, '0');
}

function answerItems(entry: EntryRow): QuestionAnswerItem[] {
  const { answers, option, text } = entry.content;
  if (Array.isArray(answers)) {
    return (answers as QuestionAnswer[]).map((answer) => {
      const ref = `Q${answer.n}`;
      return answer.skipped ? { ref, skipped: true } : { ref, option: answer.option, text: answer.text };
    });
  }
  return [
    {
      ref: entry.links[0] ?? '',
      option: typeof option === 'string' ? option : undefined,
      text: typeof text === 'string' ? text : undefined,
    },
  ];
}

/** A brief pairs answers with their questions. Other readers keep the original batch format. */
export function answerText(
  entry: EntryRow,
  questions?: ReadonlyMap<string, string>,
  words: (text: string) => string = (text) => text,
): string {
  const items = answerItems(entry).map((item) => ({
    ...item,
    question: questions?.get(item.ref),
    ...(item.skipped || item.text === undefined ? {} : { text: words(item.text) }),
  }));
  const note = entry.content.note;
  return questionAnswersText(items, typeof note === 'string' ? words(note) : undefined);
}

function answerLine(entry: EntryRow, questions?: ReadonlyMap<string, string>): string {
  const items = answerItems(entry).map((item) => {
    const title = questions?.get(item.ref);
    // Leave room for the choice even when the question alone would fill the line.
    const question = title ? clip(title.replace(/\s+/gu, ' '), LINE_LIMIT / 2) : undefined;
    if (item.skipped) return { ...item, question };
    return {
      ref: item.ref,
      question,
      option: item.option === undefined ? undefined : firstSentence(item.option),
      text: item.text === undefined ? undefined : firstSentence(item.text),
    };
  });
  const note = typeof entry.content.note === 'string' ? firstSentence(entry.content.note) : '';
  return clip([questionAnswersSummary(items), note].filter(Boolean).join(' · '));
}

/** What an entry says, whole: the user's words, a reply, or the content as JSON. */
export function entryText(entry: EntryRow): string {
  const content = entry.content as Record<string, unknown>;
  if (entry.kind === 'user.answer') return answerText(entry);
  if (entry.kind === 'user.message' || entry.kind === 'worker.message') return String(content.text);
  if (entry.kind === 'router.turn_end' || entry.kind === 'worker.turn_end') return String(content.reply);
  if (entry.kind === 'system.event' && content.event === 'preference_changed')
    return preferenceChanged(content.preference as PreferenceView, content.dropped as string[]);
  if (entry.kind === 'system.event' && content.workerSession) return workerEventText(content, entry.links);
  if (entry.kind === 'system.event' && content.event === 'approval_reminder') return approvalReminder(entry.links);
  if (entry.kind === 'system.event' && content.event === 'session_switched')
    return sessionSwitchedText(content as unknown as SessionSwitched, entry.links);
  if (entry.kind === 'system.event' && content.event === 'switch_requested')
    return switchRequestedText(content.model as Parameters<typeof switchRequestedText>[0]);
  const clock = clockRecordText(entry);
  if (clock !== null) return clock;
  const direct = directRecordText(entry);
  if (direct !== null) return direct;
  if (entry.kind === 'router.call' && !content.builtin)
    return JSON.stringify({ ...content, args: displayArgs(String(content.tool), content.args) });
  return JSON.stringify(content);
}

/** Worker names are permanent within a Coordinator. Archived Workers still own their old replies. */
export function fullContextNames(tx: Tx, id: string): Set<string> {
  const rows = tx
    .select({ name: crdWorkers.name })
    .from(crdWorkers)
    .where(and(eq(crdWorkers.coordinatorId, id), eq(crdWorkers.fullContext, true)))
    .all();
  return new Set(rows.map((row) => row.name));
}

/** What an entry says to the Router, with the truncation rules for its kind. */
export function entryBody(
  tx: Tx,
  entry: EntryRow,
  limit: number,
  fullContext?: ReadonlySet<string>,
  brief = false,
): string {
  const text = entryText(entry);
  if (entry.kind === 'worker.turn_end') {
    const c = entry.content;
    const replyLimit = (fullContext ?? fullContextNames(tx, entry.coordinatorId)).has(entry.from) ? Infinity : limit;
    const approvals = brief ? undefined : staleTaskApprovals(tx, entry.coordinatorId, { turn: entry.seq });
    const assigned = brief
      ? undefined
      : assignedWorkerTasks(tx, entry.coordinatorId, entry.from, entry.inBatch).map((t) => ({
          ...t,
          staleApproval: approvals?.get(t.n),
        }));
    return workerTurnText(
      cut(text, replyLimit),
      {
        ...c,
        background: backgroundInput(c.backgroundTaskDetails, entry.at),
        assigned,
        artifacts: Array.isArray(c.artifacts)
          ? c.artifacts.map((a) => ({ ...a, id: displayArtifact(a.id) }))
          : undefined,
        error: typeof c.error === 'string' ? cut(c.error, limit) : c.error,
      },
      entry.links.filter(isEntryId),
      tx
        .select({
          path: crdReplyFiles.path,
          artifact: crdReplyFiles.artifact,
          artifactVersion: crdReplyFiles.artifactVersion,
        })
        .from(crdReplyFiles)
        .where(
          and(
            eq(crdReplyFiles.coordinatorId, entry.coordinatorId),
            eq(crdReplyFiles.entry, entry.seq),
            eq(crdReplyFiles.unsubmitted, true),
          ),
        )
        .orderBy(asc(crdReplyFiles.n))
        .all()
        .map(({ path, artifact, artifactVersion }) => ({
          path,
          artifact: artifact === null ? null : artifactId(artifact, artifactVersion ?? 1),
        })),
      brief,
    );
  }
  if (entry.kind === 'user.message') return userWords(tx, entry);
  if (entry.kind === 'worker.message' && entry.to === 'router')
    return workerNotificationText(cut(text, limit), entry.expects === 'act', brief);
  if (entry.kind === 'user.answer') return text;
  // Each reminder is bounded at creation and has already been settled by the time this entry is read.
  if (
    entry.kind === 'system.event' &&
    (entry.content.event === 'reminder_due' || entry.content.event === 'preference_changed')
  )
    return text;
  return cut(text, limit);
}

/**
 * The user's words as an agent gets them: with attachments (9b), each placeholder replaced by the path on
 * the device, those not mentioned listed after; an attachment not delivered keeps its placeholder.
 */
export function userWords(tx: Tx, entry: EntryRow): string {
  return message(tx, entry).text;
}

/** Only the current batch sends images. Briefs, reads and Worker inputs keep paths. */
function message(tx: Tx, entry: EntryRow, imageOffset?: number) {
  const description = String(entry.content.text);
  if (!Array.isArray(entry.content.attachments)) return { text: description, images: [] };
  const attachments = attachmentRows(tx, entry.coordinatorId, [entry.seq]).flatMap((a) => {
    if (a.path === null) return [];
    const native = imageOffset !== undefined && entry.to === 'router' && isNativeImage(a);
    return [{ itemId: a.fileId, name: a.name, mime: a.mime, size: a.size, path: a.path, native }];
  });
  return composePrompt({ description, attachments, imageOffset });
}

/**
 * An entry in a list line: its id, kind, who it is from and its first sentence (a call: the call,
 * clipped). Words that are blank but have attachments: the attachments' names.
 */
export function entryLine(tx: Tx, entry: EntryRow, questions?: ReadonlyMap<string, string>): ThreadEntry {
  const { seq, kind, from, to } = entry;
  if (kind === 'router.call') {
    const call = entry.content as unknown as RouterCallContent;
    return {
      seq,
      kind,
      from,
      text: '',
      call: {
        tool: call.tool,
        args: JSON.stringify(displayArgs(call.tool, call.args ?? {})),
        returned: entry.links.map(displayArtifact),
        rejected: entry.rejected,
        limit: LINE_LIMIT,
      },
    };
  }
  const text = kind === 'user.answer' ? answerLine(entry, questions) : lineText(tx, entry);
  return { seq, kind, from, to, text: text.replace(/[\r\n\u2028\u2029]/gu, ' ') };
}

function lineText(tx: Tx, entry: EntryRow): string {
  if (entry.kind === 'user.message' && Array.isArray(entry.content.attachments)) {
    const sentence = firstSentence(String(entry.content.text));
    if (sentence.trim()) return sentence;
    return clip(
      attachmentRows(tx, entry.coordinatorId, [entry.seq])
        .map((a) => a.name)
        .join(', '),
    );
  }
  return firstSentence(entryText(entry));
}

export function batchEntryHeader(
  entry: Pick<EntryRow, 'seq' | 'kind' | 'from' | 'to' | 'at' | 'expects'>,
): RouterBatchEntryHeader {
  return {
    id: entryId(entry.seq),
    kind: entry.kind,
    from: entry.from,
    to: entry.to === 'router' ? null : entry.to,
    at: entry.at,
    expects: entry.expects as Expects,
  };
}

export function composeBatch(tx: Tx, pending: EntryRow[], sentAt: string, suffix: string, limit: number) {
  const images: SessionImage[] = [];
  const entries = [];
  const seqs: number[] = [];
  let names: ReadonlySet<string> | undefined;
  for (const entry of pending) {
    if (entry.kind === 'worker.turn_end') names ??= fullContextNames(tx, entry.coordinatorId);
    const user = entry.kind === 'user.message' ? message(tx, entry, images.length) : null;
    // Each upload group fits one send. Keep the next group and all later entries for the next batch.
    if (user && images.length + user.images.length > SESSION_IMAGES_MAX) break;
    if (user) images.push(...user.images);
    let text = user?.text ?? entryBody(tx, entry, limit, names);
    if (user && entry.content.overview) text += '\n\n' + overviewInstructions;
    if (user && entry.content.recap)
      text += '\n\n' + recapInstructions(localTime(entry.at), previousRecap(tx, entry.coordinatorId, entry.seq)?.seq);
    entries.push({ ...batchEntryHeader(entry), text });
    seqs.push(entry.seq);
  }
  return { text: composeRouterBatch({ sentAt, suffix, entries }), images, seqs };
}

/** Retry the stored text. Recover the image order from its immutable inputs, never from paths in text. */
export function retryImages(tx: Tx, id: string, batch: number): SessionImage[] {
  const entries = tx
    .select()
    .from(crdEntries)
    .where(
      and(
        eq(crdEntries.coordinatorId, id),
        eq(crdEntries.inBatch, batch),
        visibleToRouter(),
        eq(crdEntries.kind, 'user.message'),
        eq(crdEntries.to, 'router'),
      ),
    )
    .orderBy(asc(crdEntries.seq))
    .all();
  // Batches created before the image limit was applied may span more than one upload group.
  return entries.flatMap((entry) => message(tx, entry, 0).images).slice(0, SESSION_IMAGES_MAX);
}
