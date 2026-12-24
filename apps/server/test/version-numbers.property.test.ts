import { runOf } from '../src/domain/issue-sessions/runs.ts';
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it, onTestFinished } from '@vibench/test-kit';
import type { Tx } from '../src/db/client.ts';
import { categories, issueItems, issueItemVersions, sessions, submissions } from '../src/db/schema.ts';
import { addArtifactVersion, addPlanVersion, findPlanItem } from '../src/domain/issue-sessions/issue-items.ts';
import { removePlan, removePlanVersion } from '../src/domain/issue-sessions/plan-removal.ts';
import { removalScope, removeSessions } from '../src/domain/issue-sessions/removal-scope.ts';
import { removeArtifactsSubmission } from '../src/domain/issue-sessions/submission-removal.ts';
import { insertSubmission } from '../src/domain/issue-sessions/submissions.ts';
import { addSession, reportFixture } from './support/report-fixture.ts';

// Version numbers only go up (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md): whatever was
// deleted in between, an item's next version is one more than the highest it ever had, so a deleted
// version's number is never used again; an item deleted as a whole starts again from 1. Random sequences of
// submissions and deletions from fixed seeds: the same every run. VIBENCH_PROPERTY_RUNS=<n> tries more seeds.

const RUNS = Number(process.env.VIBENCH_PROPERTY_RUNS ?? 30);
const FIRST_SEED = Number(process.env.VIBENCH_PROPERTY_SEED ?? 20261124);
/** Seeds in one test: all of them together come close to its time limit on a slow machine. */
const SEEDS_PER_TEST = 5;
const STEPS = 40;
const NAMES = ['a.html', 'b.md', 'c.png'];

/** mulberry32: a small deterministic generator. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Key = 'plan' | (typeof NAMES)[number];

/** Deleting the last session takes the issue back to a draft, into the backlog. */
function withBacklog<T extends Tx>(db: T): T {
  const at = '2026-11-07T00:00:00.000Z';
  db.insert(categories).values({ id: 'backlog', projectId: 'p', name: 'Backlog', type: 'backlog', description: '', position: 0, createdAt: at, updatedAt: at }).run();
  return db;
}

class Run {
  readonly db = withBacklog(reportFixture().db);
  /** The highest number each existing item has had; an item that is gone has no entry. */
  readonly highest = new Map<Key, number>();
  readonly log: string[] = [];
  private minute = 0;
  private sessionCount = 0;
  private readonly next: () => number;
  constructor(next: () => number) {
    this.next = next;
    onTestFinished(() => this.db.$client.close());
  }

  at(): string {
    this.minute += 1;
    return new Date(Date.UTC(2026, 10, 24, 0, this.minute)).toISOString();
  }

  pick<T>(values: T[]): T | undefined {
    return values.length ? values[Math.floor(this.next() * values.length)] : undefined;
  }

  codingSessions() {
    return this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.issueId, 'i'), eq(sessions.role, 'coding')))
      .all();
  }

  item(key: Key) {
    return key === 'plan'
      ? findPlanItem(this.db, 'i')
      : this.db
          .select()
          .from(issueItems)
          .where(and(eq(issueItems.issueId, 'i'), eq(issueItems.type, 'artifact'), eq(issueItems.name, key)))
          .get();
  }

  numbers(itemId: string): number[] {
    return this.db
      .select({ version: issueItemVersions.version })
      .from(issueItemVersions)
      .where(eq(issueItemVersions.issueItemId, itemId))
      .all()
      .map((v) => v.version);
  }

  /** A new version of the item came with this number. */
  added(key: Key, number: number): void {
    const before = this.highest.get(key) ?? 0;
    expect(number, `${key}: ${this.log.join(' → ')}`).toBe(before + 1);
    this.highest.set(key, number);
  }

  /** After a deletion: an item that is gone starts again; the ones left keep their highest. */
  settle(): void {
    for (const key of [...this.highest.keys()]) {
      const item = this.item(key);
      if (!item) this.highest.delete(key);
      else for (const number of this.numbers(item.id)) expect(number).toBeLessThanOrEqual(this.highest.get(key)!);
    }
  }

  step(): void {
    const sessionsNow = this.codingSessions();
    const choice = this.next();
    const session = this.pick(sessionsNow);
    if (!session || choice < 0.1) {
      this.sessionCount += 1;
      addSession(this.db, `s${this.sessionCount}`);
      this.log.push('session');
    } else if (choice < 0.3) this.db.transaction((tx) => this.plan(tx, session));
    else if (choice < 0.55) this.db.transaction((tx) => this.artifacts(tx, session));
    else if (choice < 0.7) this.db.transaction((tx) => this.deleteVersion(tx));
    else if (choice < 0.83) this.db.transaction((tx) => this.deleteBatch(tx));
    else if (choice < 0.92) this.db.transaction((tx) => this.deleteSession(tx, session.id));
    else this.db.transaction((tx) => this.deletePlan(tx));
    this.settle();
  }

  plan(tx: Tx, session: { id: string; issueId: string }): void {
    const version = addPlanVersion(tx, session, `req_${this.minute}`, { plan: `# ${this.minute}` }, this.at());
    this.log.push(`plan V${version.version}`);
    this.added('plan', version.version);
  }

  artifacts(tx: Tx, session: { id: string; issueId: string }): void {
    const names = NAMES.filter(() => this.next() < 0.5);
    if (!names.length) names.push(this.pick(NAMES)!);
    const at = this.at();
    const linked = names.map((name) => {
      const bytes = Buffer.from(`${name} ${at}`);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const file = {
        name,
        path: `/repo/${name}`,
        mime: 'text/plain',
        size: bytes.length,
        bytes,
        sha256,
        modifiedAt: null,
        deviceId: 'd',
      };
      const { id, fileId } = addArtifactVersion(tx, session, file, at);
      const number = tx.select().from(issueItemVersions).where(eq(issueItemVersions.id, id)).get()!.version;
      this.log.push(`${name} V${number}`);
      this.added(name, number);
      return { fileId, role: 'artifact' as const };
    });
    insertSubmission(
      tx,
      {
        issueId: 'i',
        sessionId: session.id,
        kind: 'artifacts',
        reportId: null,
        conclusion: null,
        verdict: null,
        confirmItems: null,
        title: `batch ${at}`,
        createdAt: at,
      },
      linked,
    );
  }

  /** One version of the plan goes, the others stay; the last one takes the plan with it. */
  deleteVersion(tx: Tx): void {
    const plan = findPlanItem(tx, 'i');
    if (!plan) return;
    const versions = tx.select().from(issueItemVersions).where(eq(issueItemVersions.issueItemId, plan.id)).all();
    const version = this.pick(versions)!;
    this.log.push(`delete plan V${version.version}`);
    removePlanVersion(tx, { issueId: 'i', itemId: plan.id, version: String(version.version) }, this.at());
  }

  /** A batch of artifacts goes with the versions it brought. */
  deleteBatch(tx: Tx): void {
    const batch = this.pick(tx.select().from(submissions).where(eq(submissions.kind, 'artifacts')).all());
    if (!batch) return;
    this.log.push(`delete ${batch.title}`);
    removeArtifactsSubmission(tx, 'i', batch.id, this.at());
  }

  deleteSession(tx: Tx, sessionId: string): void {
    this.log.push(`delete ${sessionId}`);
    removeSessions(tx, runOf(tx, 'i'), removalScope(tx, 'i', [sessionId]), this.at());
  }

  deletePlan(tx: Tx): void {
    const plan = findPlanItem(tx, 'i');
    if (!plan) return;
    this.log.push('delete plan');
    removePlan(tx, 'i', plan.id, this.at());
  }
}

describe('版本号只增不减', () => {
  const seeds = Array.from({ length: RUNS }, (_, run) => FIRST_SEED + run);
  for (let first = 0; first < RUNS; first += SEEDS_PER_TEST) {
    const group = seeds.slice(first, first + SEEDS_PER_TEST);
    it(`随机交错地交 plan、交产物、删 plan 的一版、删一批产物、删会话、删整个 plan：每个 item 新出的版本号都比它出现过的号大 1，整个删掉的从 1 开始（种子 ${group[0]}–${group.at(-1)}）`, () => {
      for (const seed of group) {
        const model = new Run(generator(seed));
        model.log.push(`seed ${seed}`);
        for (let i = 0; i < STEPS; i++) model.step();
      }
    });
  }

  it('例子：删掉最新的 V2 之后，下一版是 V3', () => {
    const model = new Run(generator(1));
    const session = addSession(model.db, 's1');
    model.db.transaction((tx) => {
      model.plan(tx, session);
      model.plan(tx, session);
    });
    const plan = findPlanItem(model.db, 'i')!;
    model.db.transaction((tx) => removePlanVersion(tx, { issueId: 'i', itemId: plan.id, version: '2' }, model.at()));
    const third = model.db.transaction((tx) => addPlanVersion(tx, session, 'req_3', { plan: '# 3' }, model.at()));
    expect(third.version).toBe(3);
    expect(model.numbers(plan.id)).toEqual([1, 3]);
  });
});
