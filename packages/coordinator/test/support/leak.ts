import { artifactId } from '../../src/components/artifacts.ts';
import { expect } from '@vibench/test-kit';
import { routerBrief, workerBrief } from '../../src/composer/brief.ts';
import type { ToolCaller } from '../../src/index.ts';
import { crdArtifacts, crdDecisions, crdQuestions, crdTasks, crdWorkers } from '../../src/schema.ts';
import { eq } from 'drizzle-orm';
import type { ScriptedRouter } from './scripted-router.ts';
import { testCtx } from './worker.ts';
import type { Seam } from './world.ts';

// What the Router and the Workers' tools are given, all of it, read now: for the leak test of the words
// said in a Worker's session (kb/plans/coordinator/coordinator-interactions.md「对 Router 隐藏」, G1a). Each
// later step adds its own story to direct-leak.test.ts and checks it with the same two functions, so that
// a new read of the Thread is caught wherever it is made.

export interface Seen {
  /** Where it was read, for the failure's message. */
  where: string;
  text: string;
}

const ROUTER_LISTS = ['tasks', 'flags', 'workers', 'decisions', 'questions', 'artifacts', 'reminders', 'entries'];
const WORKER_LISTS = ['tasks', 'flags', 'workers', 'decisions', 'questions', 'artifacts'];

/** Every id there is to read: each entry, each Worker (archived too), each Task, Artifact, Decision, Question. */
function ids(w: Seam, id: string): string[] {
  const db = w.db;
  return [
    ...w.thread(id).map((e) => 'E:' + e.seq),
    ...db
      .select()
      .from(crdWorkers)
      .where(eq(crdWorkers.coordinatorId, id))
      .all()
      .map((r) => r.name),
    ...db
      .select()
      .from(crdTasks)
      .where(eq(crdTasks.coordinatorId, id))
      .all()
      .map((r) => 'T' + r.n),
    ...db
      .select()
      .from(crdArtifacts)
      .where(eq(crdArtifacts.coordinatorId, id))
      .all()
      .map((r) => artifactId(r.n, r.version)),
    ...db
      .select()
      .from(crdDecisions)
      .where(eq(crdDecisions.coordinatorId, id))
      .all()
      .map((r) => 'D' + r.n),
    ...db
      .select()
      .from(crdQuestions)
      .where(eq(crdQuestions.coordinatorId, id))
      .all()
      .map((r) => 'Q' + r.n),
  ];
}

/**
 * What one reader's read tools return: read_status, each list, read of each id. A refusal says the id it
 * was asked for (no such entry): that id is not counted as told.
 */
function reads(w: Seam, who: string, caller: ToolCaller, lists: string[], every: string[]): Seen[] {
  const seen: Seen[] = [];
  const call = (tool: string, args: Record<string, unknown>) => {
    const result = w.coordinators.callTool(caller, tool, args);
    const asked = typeof args.id === 'string' ? args.id : null;
    const text = result.ok ? result.text : asked ? result.reason.replaceAll(asked, '<asked>') : result.reason;
    seen.push({ where: `${who} ${tool} ${JSON.stringify(args)}`, text });
  };
  call('read_status', {});
  for (const what of lists) call('list', what === 'entries' ? { what, limit: 100 } : { what });
  for (const each of every) call('read', { id: each });
  return seen;
}

/**
 * Everything given to the Router and to the advisors, as of now: every attempt's text and every batch (a
 * brief of a new session among them), the Router's brief as it would be built now, each advisor's brief,
 * and what their read tools return. The ids are taken first and the advisors read before the Router: the
 * Router's calls are recorded, and the ids it is made to ask for here are no words of its own.
 */
export function routerSees(w: Seam, id: string, router: ScriptedRouter, advisors: string[] = []): Seen[] {
  const ctx = testCtx(w);
  const every = ids(w, id);
  return [
    ...router.sent.map((sent, n) => ({ where: `attempt ${n + 1}`, text: sent.text })),
    ...w.batches(id).map((batch) => ({ where: `batch ${batch.n}`, text: batch.text })),
    { where: 'the Router’s brief', text: routerBrief(ctx, w.db, w.coordinator(id)) },
    ...advisors.flatMap((name) => {
      const sessionId = w.coordinators.worker(id, name)!.sessions.at(-1)!.sessionId;
      return [
        { where: `${name}’s brief`, text: workerBrief(ctx, w.db, id, name, { suffix: 'leak00' }) },
        ...reads(w, name, { coordinatorId: id, sessionId }, WORKER_LISTS, every),
      ];
    }),
    ...reads(w, 'Router', { coordinatorId: id, sessionId: w.current(id) }, ROUTER_LISTS, every),
  ];
}

/** Check references and compact Thread line numbers, excluding only the fixed example in the header. */
export function expectNoLeak(seen: Seen[], hidden: { markers: string[]; seqs: number[] }): void {
  const leaks = seen.flatMap(({ where, text }) => {
    const body = text.replace(/^ROUTER is you\. Unnamed tool calls are yours\. In tools write entry 12 as E:12\./m, '');
    return [
      ...hidden.markers.filter((marker) => text.includes(marker)).map((marker) => `${where}: ${marker}`),
      ...hidden.seqs
        .filter((seq) => new RegExp(`E:${seq}(?!\\d)|^${seq} `, 'm').test(body))
        .map((seq) => `${where}: E:${seq}`),
    ];
  });
  expect(leaks).toEqual([]);
}
