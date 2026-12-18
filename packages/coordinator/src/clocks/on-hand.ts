import { and, eq, inArray, max } from 'drizzle-orm';
import { crdAssignments, crdTasks } from '../schema.ts';
import type { Tx } from '../host.ts';
import { assignedWorkerTasks } from '../components/tasks.ts';

// What the stall and idle records list as a Worker's Tasks: those assigned to it and not done yet.

/** The Tasks not done or dropped the Worker is assigned to, as T<n>, in order. */
export function tasksOnHand(tx: Tx, coordinatorId: string, worker: string): string[] {
  return assignedWorkerTasks(tx, coordinatorId, worker)
    .filter((task) => task.status !== 'done' && task.status !== 'dropped')
    .map((task) => 'T' + task.n);
}

/** Last completion or drop across all Tasks ever assigned to this Worker. */
export function lastTaskClosedAt(tx: Tx, coordinatorId: string, worker: string): string | null {
  return (
    tx
      .select({ at: max(crdTasks.statusSince) })
      .from(crdAssignments)
      .innerJoin(
        crdTasks,
        and(eq(crdTasks.coordinatorId, crdAssignments.coordinatorId), eq(crdTasks.n, crdAssignments.task)),
      )
      .where(
        and(
          eq(crdAssignments.coordinatorId, coordinatorId),
          eq(crdAssignments.worker, worker),
          inArray(crdTasks.status, ['done', 'dropped']),
        ),
      )
      .get()?.at ?? null
  );
}
