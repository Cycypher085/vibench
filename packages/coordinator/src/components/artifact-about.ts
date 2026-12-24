import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { Tx } from '../host.ts';
import { type ArtifactRow, crdAssignments, crdEntries, type EntryRow, type TaskRow } from '../schema.ts';
import { allTasks } from './tasks.ts';

// What work an Artifact was submitted for (artifact-review.md, PRD point 4): the Task its Worker had in hand
// then, the one given last when it had several; with none in hand, the last it was given. Never given one: how
// the words began that started the turn. What the Worker was given afterwards changes nothing.

export interface ArtifactAbout {
  /** null: its Worker never had a Task. */
  task: number | null;
  /** The Task's title, or the first line of the words that started the turn. */
  text: string;
}

const TEXT_MAX = 200;
const CLOSED = new Set<TaskRow['status']>(['done', 'dropped']);

/**
 * The Task a Worker had in hand at an entry of the Thread and its time, by the rule above; none when it was never
 * given one before. Reads the Tasks and the assignments once.
 */
export function taskInHand(tx: Tx, id: string): (worker: string, entry: number, at: string) => TaskRow | undefined {
  const tasks = new Map(allTasks(tx, id).map((task) => [task.n, task]));
  const assignments = tx
    .select({ task: crdAssignments.task, worker: crdAssignments.worker, entry: crdAssignments.entry })
    .from(crdAssignments)
    .where(eq(crdAssignments.coordinatorId, id))
    .orderBy(asc(crdAssignments.entry))
    .all();
  return (worker, entry, at) => {
    const given = assignments.filter((a) => a.worker === worker && a.entry < entry).map((a) => tasks.get(a.task)!);
    return given.findLast((t) => !CLOSED.has(t.status) || t.statusSince > at) ?? given.at(-1);
  };
}

/** What the sessions were sent is read only when a Worker had no Task. */
export function artifactAbout(tx: Tx, id: string): (artifact: ArtifactRow) => ArtifactAbout | null {
  const inHand = taskInHand(tx, id);
  let sent: ((artifact: ArtifactRow) => string | undefined) | undefined;
  return (artifact) => {
    const task = inHand(artifact.worker, artifact.entry, artifact.createdAt);
    if (task) return { task: task.n, text: task.title };
    sent ??= turnStarts(tx, id);
    const text = sent(artifact);
    return text === undefined ? null : { task: null, text };
  };
}

/** The first line of what started the turn an Artifact was submitted in. */
function turnStarts(tx: Tx, id: string) {
  const e = crdEntries;
  const of = eq(e.coordinatorId, id);
  const inputs = tx
    .select({ seq: e.seq, session: e.inputSession, kind: e.kind, content: e.content })
    .from(e)
    .where(and(of, isNotNull(e.inputSession)))
    .orderBy(asc(e.seq))
    .all()
    .flatMap((row) => {
      const line = firstLine(inputText(row));
      return line ? [{ ...row, line }] : [];
    });
  const ends = tx
    .select({ seq: e.seq, session: e.sessionId })
    .from(e)
    .where(and(of, eq(e.kind, 'worker.turn_end')))
    .orderBy(asc(e.seq))
    .all();
  return ({ entry, sessionId }: ArtifactRow) => {
    const before = inputs.filter((input) => input.session === sessionId && input.seq < entry);
    const lastEnd = ends.findLast((end) => end.session === sessionId && end.seq < entry)?.seq ?? 0;
    // One sent while the turn before still ran is older than its end: then it is the latest that started this one.
    return (before.find((input) => input.seq > lastEnd) ?? before.at(-1))?.line;
  };
}

function inputText({ kind, content }: Pick<EntryRow, 'kind' | 'content'>): string {
  const text = kind === 'router.call' ? (content.args as { message?: unknown }).message : content.text;
  return typeof text === 'string' ? text : '';
}

function firstLine(text: string): string {
  const line = text.split(/[\r\n\u2028\u2029]+/u).find((part) => part.trim()) ?? '';
  return Array.from(line.trim()).slice(0, TEXT_MAX).join('');
}
