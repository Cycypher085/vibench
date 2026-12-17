import { coordinatorRow } from './context.ts';
import type { CoordinatorRow } from './schema.ts';
import type { Tx } from './host.ts';

// What needs the user (kb/plans/coordinator/clocks-and-recovery.md 10a「通知」): one function for the
// whole view, the summary's attention and the notices, so none of them guesses from the state.

/**
 * Whether the Router needs a person: the coordinator open, and the Router stopped with the package's
 * automatic retries made (final; an end is not), or waiting on a usage limit only a person can continue.
 * Retrying by itself, waiting on a known time or for the device: no.
 */
export function routerNeedsUser(tx: Tx, coordinatorId: string): boolean {
  return routerRowNeedsUser(coordinatorRow(tx, coordinatorId));
}

/** The same decision for a host reading many Coordinators in one snapshot. */
export function routerRowNeedsUser(row: Pick<CoordinatorRow, 'status' | 'routerState' | 'routerReason'> | undefined): boolean {
  if (!row || row.status !== 'open') return false;
  const reason = row.routerReason;
  if (row.routerState === 'stopped') return reason?.final === true && reason.code !== 'end';
  if (row.routerState === 'waiting') return reason?.code === 'usage_limit' && reason.manual === true;
  return false;
}
