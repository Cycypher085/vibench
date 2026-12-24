// process.end (protocol v18): ends one recorded Agent process group that nobody holds. Which group
// belongs to no session is the server's call; this only checks the record and that it is not held.
import type { CommandPayload } from '@vibench/protocol';
import { CommandError } from '../errors.ts';
import type { Logger } from '../log.ts';
import { endGroup, groupOf, holderOf, listRecords, reconcileRecord } from '../orphans.ts';
import { processes, type ProcessInfo } from '../process-table.ts';
import { rmSync } from 'node:fs';

export interface ProcessEndOptions {
  stateDir: string;
  /** The sessions running in this dispatcher: process group id → session id. */
  running: () => Map<number, string>;
  graceMs?: number;
  log?: Logger;
  /**
   * The group is held for this session: when the device store has it ended, stops its process through the session's
   * runner and says true; false leaves it held (process_held).
   */
  stopEnded?: (sessionId: string) => Promise<boolean>;
  /** Tests: the process table. */
  processTable?: () => ProcessInfo[];
}

export async function processEnd({ pid, startedAt }: CommandPayload<'process.end'>, options: ProcessEndOptions): Promise<object> {
  // The records first: one written after the table was taken would look gone (orphans.ts).
  const found = listRecords(options.stateDir).find(({ record }) => record.pid === pid && record.startedAt === startedAt);
  if (!found) throw new CommandError('process_not_found', `no recorded process group ${pid} started at ${startedAt}`);
  const look = options.processTable ?? processes.table;
  const seen = processes.moment();
  const table = look();
  let group = reconcileRecord(found, table, seen, options.log);
  // Gone, or what is left cannot be proven to be that group (its leader gone, orphans.ts): not ours to end.
  if (!group) throw new CommandError('process_not_found', `process group ${pid} is gone already, or what is left of it is not provably the recorded group`);
  const heldBy = options.running().get(pid);
  if (heldBy !== undefined || group.leader?.ppid === process.pid) {
    // Held for a session the device store has ended (a late end, 决定 31, review rl-p6-rev9 B5): its runner stops it
    // without touching the session, and what is left of the group goes below. Any other held one is the session's.
    if (heldBy === undefined || !(await options.stopEnded?.(heldBy)))
      throw new CommandError('process_held', `process group ${pid} belongs to a session this dispatcher runs; stop the session instead`);
    // The runner's stop can last until the Agent has gone (session-manager.ts): meanwhile members may have exited and
    // their pids gone to other processes (review rl-p6-rev9 B5, second round). Before any signal the group is read
    // again and made sure of; only what is in it now is signalled, and nothing when none of it is left.
    const now = groupOf(group.record, look());
    if (!now) {
      rmSync(found.path, { force: true });
      return {};
    }
    group = now;
  } else {
    const holder = holderOf(group, table);
    if (holder !== undefined)
      throw new CommandError('process_held', `process group ${pid} still has its parent ${holder}`);
  }
  if (!(await endGroup(group, options.graceMs)))
    throw new CommandError('internal_error', `process group ${pid} is still there after SIGKILL`);
  rmSync(found.path, { force: true });
  return {};
}
