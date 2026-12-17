// The records in state_dir/agent-processes as the tests set them up: when a group was last seen alive
// (seenAt) is what tells a group without its leader from another program's that took the number.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { processTable } from '../../src/orphans.ts';

function recordFile(stateDir: string, pid: number): string {
  return join(stateDir, 'agent-processes', `${pid}.json`);
}

export function readRecord(stateDir: string, pid: number): Record<string, unknown> {
  return JSON.parse(readFileSync(recordFile(stateDir, pid), 'utf8')) as Record<string, unknown>;
}

/** Sets seenAt, or takes it out (a record from before the field existed). */
export function setSeenAt(stateDir: string, pid: number, at: number | undefined): void {
  const { seenAt: _, ...record } = readRecord(stateDir, pid);
  writeFileSync(
    recordFile(stateDir, pid),
    JSON.stringify(at === undefined ? record : { ...record, seenAt: new Date(at).toISOString() }),
  );
}

/** The latest start time among the group's members, as ps gives it (to the second). */
export function latestMemberStart(pgid: number): number {
  return Math.max(
    ...processTable()
      .filter((info) => info.pgid === pgid)
      .map((info) => Date.parse(info.startedAt)),
  );
}

/**
 * As if the group had been seen alive once every member had started: what the monitor's samples do
 * while the dispatcher runs. ps gives a start to the second, so a whole second after the latest one.
 */
export function seenAfterMembers(stateDir: string, pgid: number): void {
  setSeenAt(stateDir, pgid, latestMemberStart(pgid) + 1000);
}
