import type { World } from './fake-server/world.ts';
import type { Session, TurnReport } from '@/lib/api/types.ts';

/** An applied report's optional data, absent before its first successful run. */
export const EMPTY_REPORT = {
  turnItemId: null,
  id: null,
  development: null,
  verification: null,
  verdict: null,
  confirmItems: [],
  outcome: null,
  followUpAt: null,
  submissions: [],
} satisfies Pick<
  NonNullable<Session['report']>,
  | 'turnItemId'
  | 'id'
  | 'development'
  | 'verification'
  | 'verdict'
  | 'confirmItems'
  | 'outcome'
  | 'followUpAt'
  | 'submissions'
>;

/** Store a successful application before publishing the session update. Attempts may target another end. */
export function storeTurnReport(world: World, session: Session) {
  const report = session.report;
  if (!report?.id || report.turnItemId == null) return;
  const { id, turnItemId, development, verdict, confirmItems, outcome, followUpAt, at, submissions } = report;
  const applied: TurnReport = {
    id,
    turnItemId,
    development,
    verdict,
    confirmItems,
    outcome,
    followUpAt,
    at,
    submissions,
    verification: report.verification ?? 'none',
    conclusion: report.conclusion ?? '',
  };
  const lists = (world.reports ??= {});
  lists[session.id] = [...(lists[session.id] ?? []).filter((old) => old.turnItemId !== turnItemId), applied].sort(
    (a, b) => a.turnItemId - b.turnItemId,
  );
}

/** Seed scenes with one previously applied report at a known end. */
export function seedReport(world: World, session: Session, turnItemId?: number) {
  if (!session.report) return;
  session.report.turnItemId =
    turnItemId ?? world.items[session.id]?.findLast((item) => item.kind === 'turn_end')?.id ?? null;
  storeTurnReport(world, session);
}
