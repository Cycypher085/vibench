import type { Tx } from '../host.ts';
import { assignedWorkerTasks } from '../components/tasks.ts';

// What the stall and idle records list as a Worker's Tasks: those assigned to it and not done yet.

/** The Tasks not done or dropped the Worker is assigned to, as T<n>, in order. */
export function tasksOnHand(tx: Tx, coordinatorId: string, worker: string): string[] {
  return assignedWorkerTasks(tx, coordinatorId, worker)
    .filter((task) => task.status !== 'done' && task.status !== 'dropped')
    .map((task) => 'T' + task.n);
}
