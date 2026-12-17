import { briefWords, threadEntry, threadGuide, workerTurnFacts } from '@vibench/prompts';
import { asc, eq } from 'drizzle-orm';
import { BRIEF_FOLD } from '../context.ts';
import { cancelled, hiddenFromRouter, privateSpeech } from '../entries.ts';
import type { Tx } from '../host.ts';
import { inspectionColumns } from '../inspection.ts';
import { crdAttachments, crdBatchAttempts, crdCoordinators, crdEntries, type EntryRow } from '../schema.ts';
import { answerText, entryText } from './batch.ts';
import { firstSentence, LINE_LIMIT } from './truncate.ts';

interface Options {
  short: boolean;
  seq?: [number, number];
  who?: string;
}

function mark(row: EntryRow) {
  if (cancelled(row)) return '[cancelled]';
  const hidden = privateSpeech(row) || hiddenFromRouter(row);
  return [hidden && '[private]', row.held && '[' + row.held + ']'].filter(Boolean).join(' ');
}

function callBody(row: EntryRow, short: boolean) {
  const c = row.content;
  const result = row.rejected ? (c.rejection ?? c.result) : (c.result ?? c.returned);
  const value = typeof result === 'string' ? result : JSON.stringify(result);
  return {
    tool: String(c.tool),
    args: JSON.stringify(c.args ?? {}),
    rejected: row.rejected,
    returned: [],
    result: value,
    limit: short ? LINE_LIMIT : undefined,
  };
}

function render(row: EntryRow, time: string, files: string[], short: boolean) {
  const { seq, kind, from, to } = row;
  const base = { seq, kind, from, to, time, mark: mark(row) };
  if (kind === 'router.call' || kind === 'worker.call')
    return threadEntry({ ...base, text: '', call: callBody(row, short) });
  const fold = (text: string) => briefWords(text, BRIEF_FOLD);
  const words = entryText(row);
  if (kind === 'user.answer' || kind === 'user.message' || kind === 'router.turn_end') {
    const full = [words, ...files].join('\n');
    const text = !short ? full : kind === 'user.answer' ? answerText(row, undefined, fold) : fold(full);
    return threadEntry({ ...base, text });
  }
  const facts = kind === 'worker.turn_end' ? workerTurnFacts(row.content) : '';
  const full = facts ? words + '\n' + facts : words;
  const text = short ? firstSentence(full) : full;
  return threadEntry({ ...base, text, shortened: text !== full });
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The Thread is in seq order even if the wall clock went backwards. Insert attempts by start time. */
export function threadLines(tx: Tx, id: string, { short, seq, who }: Options): string[] | undefined {
  const c = tx.select({ title: crdCoordinators.title }).from(crdCoordinators).where(eq(crdCoordinators.id, id)).get();
  if (!c) return undefined;
  const all = tx
    .select(inspectionColumns(tx, crdEntries))
    .from(crdEntries)
    .where(eq(crdEntries.coordinatorId, id))
    .orderBy(asc(crdEntries.seq))
    .all();
  const rows = all.filter(
    (e) => (!seq || (e.seq >= seq[0] && e.seq <= seq[1])) && (!who || [e.from, e.to, ...e.links].includes(who)),
  );
  const inputs = new Map<number, number[]>();
  const relevant = new Set<number>();
  for (const e of all) {
    if (e.inBatch == null) continue;
    const list = inputs.get(e.inBatch) ?? [];
    list.push(e.seq);
    inputs.set(e.inBatch, list);
  }
  for (const e of rows) {
    if (e.inBatch != null) relevant.add(e.inBatch);
    if (e.byBatch != null) relevant.add(e.byBatch);
  }
  const attempts = tx
    .select(inspectionColumns(tx, crdBatchAttempts))
    .from(crdBatchAttempts)
    .where(eq(crdBatchAttempts.coordinatorId, id))
    .orderBy(asc(crdBatchAttempts.startedAt), asc(crdBatchAttempts.batch), asc(crdBatchAttempts.n))
    .all()
    .filter((a) => (!who && !seq) || relevant.has(a.batch));
  const files = new Map<number, string[]>();
  if (rows.some((e) => Array.isArray(e.content.attachments))) {
    const attachments = tx
      .select(inspectionColumns(tx, crdAttachments))
      .from(crdAttachments)
      .where(eq(crdAttachments.coordinatorId, id))
      .orderBy(asc(crdAttachments.position))
      .all();
    for (const file of attachments) {
      const list = files.get(file.entry) ?? [];
      list.push('[File: ' + (file.path ?? file.name) + ']');
      files.set(file.entry, list);
    }
  }
  const range = rows.length ? 'entries ' + rows[0]!.seq + ' to ' + rows.at(-1)!.seq : 'no entries';
  const lines = [
    `The Thread of Coordinator ${JSON.stringify(c.title ?? '')} (${id}), ${range} of ${all.length}, oldest first. ` +
      `${rows.length} shown${who ? ' for @' + who : ''}. ` +
      threadGuide({ short }),
    '',
  ];
  let day = '';
  function time(at: string) {
    const d = new Date(at);
    const date = [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
    if (date !== day) lines.push('[' + (day = date) + ']');
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  let next = 0;
  function batches(before?: string) {
    while (next < attempts.length) {
      const a = attempts[next]!;
      if (before && a.startedAt >= before) break;
      next++;
      const stamp = time(a.startedAt);
      lines.push(
        '── batch ' +
          a.batch +
          (a.n > 1 ? ' attempt ' + a.n : '') +
          ': ' +
          (inputs.get(a.batch) ?? []).join(', ') +
          ' at ' +
          stamp +
          (a.outcome && a.outcome !== 'replied' ? ' (' + [a.outcome, a.reason].filter(Boolean).join(': ') + ')' : '') +
          (a.via === 'replace' ? ' (new session)' : ''),
      );
    }
  }
  for (const row of rows) {
    batches(row.at);
    lines.push(render(row, time(row.at), files.get(row.seq) ?? [], short));
  }
  batches();
  return lines;
}
