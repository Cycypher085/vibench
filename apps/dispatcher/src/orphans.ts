// Ends the Agent processes a previous process of this dispatcher left running, and keeps the records
// that say which process groups are this dispatcher's.
//
// A claude whose dispatcher is killed notices that its stdin closed, but it finishes the tool it
// is running first: measured, a `sleep 20` ran to its end and claude exited only then (F6 in
// kb/docs/claude-code-behavior.md). The restarted dispatcher is about to report that session as
// lost, and the server will resume it; without this the old process and the resumed one would work
// in the same directory at the same time.
//
// Every Agent process (sessions and probes) is started in a process group of its own (`detached`),
// and recorded in <state_dir>/agent-processes/<pid>.json with the start time of its leader. A record
// is only removed once the whole group is gone. Signals only go to recorded groups whose pid and start
// time both match: never to a process found by its command line, never across the machine.
//
// A group whose leader is gone is only taken for the recorded one when that can be proven: once every
// member of a group has exited, its number can go to another program, whose group would look the same
// (no process with the pid, members with that pgid). The record keeps when the group was last seen with
// members (seenAt); a member that started before then has been in the group since, so the group never
// emptied and is still the recorded one. Without such a member the record is removed and the processes
// are left alone: missing a leftover is better than ending someone else's process.
import { type AgentId, agentIdSchema } from '@vibench/protocol';
import { existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Logger } from './log.ts';

/** How long a process gets to exit on SIGTERM before it is killed. */
const GRACE_MS = 3000;
/** How long to wait for a killed process to disappear from the process table. */
const KILL_WAIT_MS = 2000;

export interface ProcessInfo {
  pid: number;
  ppid: number;
  pgid: number;
  /** `ps` lstart, to the second, as an ISO time. With pid it tells one process from a later one with the same pid. */
  startedAt: string;
  /** User and system CPU time so far. */
  cpuSeconds: number;
  rssBytes: number;
  command: string;
}

/** Hands a freshly started Agent process to the records; injected into the drivers, which do not know state_dir. */
export type RecordProcess = (pid: number, agent: AgentId) => void;

export interface AgentProcessRecord {
  /** The process group id: the pid of its leader. */
  pid: number;
  startedAt: string;
  agent: AgentId;
  /** Left out for a probe, and until the session's driver reported the pid. */
  sessionId?: string;
  /**
   * When the group was last seen with members alive: the time just before the process table that showed
   * them. Only in this file, never sent. A record from before it existed goes by startedAt.
   */
  seenAt?: string;
}

/** A recorded group with members still alive. */
export interface RecordedGroup {
  record: AgentProcessRecord;
  leader?: ProcessInfo;
  /** The processes in the group (pgid) and their descendants by ppid, the leader included while alive. */
  members: ProcessInfo[];
}

const RECORDS_DIR = 'agent-processes';

/**
 * Records a process group that was just started. Looks up the start time of its leader; a leader that
 * is gone already is not recorded (nothing would be left to find by it). Returns the record.
 */
export function recordAgentProcess(
  stateDir: string,
  { pid, agent, sessionId }: { pid: number; agent: AgentId; sessionId?: string },
): AgentProcessRecord | undefined {
  const seenAt = new Date().toISOString();
  const startedAt = startTimeOf(pid);
  if (!startedAt) return undefined;
  const record: AgentProcessRecord = { pid, startedAt, agent, ...(sessionId !== undefined && { sessionId }), seenAt };
  writeRecord(stateDir, record);
  return record;
}

/**
 * The RecordProcess the drivers get. The boundary for recording: a record that could not be written
 * must not keep the Agent from starting; the group is then only ended by the guard and the driver.
 */
export function processRecorder(stateDir: string, log: Logger): RecordProcess {
  return (pid, agent) => {
    try {
      recordAgentProcess(stateDir, { pid, agent });
    } catch (error) {
      log.warn('could not record an agent process', { pid, agent, error: String(error) });
    }
  };
}

/** The session's driver reported the pid: the record says whose group it is from now on. */
export function claimAgentProcess(stateDir: string, pid: number, agent: AgentId, sessionId: string): void {
  const path = join(stateDir, RECORDS_DIR, `${pid}.json`);
  const record = existsSync(path) ? parseRecord(readFileSync(path, 'utf8')) : undefined;
  if (!record) {
    recordAgentProcess(stateDir, { pid, agent, sessionId });
    return;
  }
  writeRecord(stateDir, { ...record, sessionId });
}

/**
 * Every record with its live members. The records are read first and the process table after: a record
 * written after the table was taken would look gone. A record whose pid now belongs to a process with
 * another start time, whose whole group is gone, or whose leaderless group cannot be proven to be the
 * recorded one, is removed; the processes are not touched. A record that cannot be read stays for
 * whoever looks into it, and is skipped.
 */
export function readAgentProcesses(stateDir: string, log?: Logger): { groups: RecordedGroup[]; table: ProcessInfo[] } {
  const listed = listRecords(stateDir, log);
  const seenAt = Date.now();
  const table = listed.length ? processTable() : [];
  return { groups: reconcileRecords(listed, table, seenAt, log), table };
}

export interface ListedRecord {
  path: string;
  record: AgentProcessRecord;
}

/** readAgentProcesses for records listed before the table was taken; seenAt is the time just before it was. */
export function reconcileRecords(listed: ListedRecord[], table: ProcessInfo[], seenAt: number, log?: Logger): RecordedGroup[] {
  return listed.flatMap((entry) => {
    const group = reconcileRecord(entry, table, seenAt, log);
    return group ? [group] : [];
  });
}

/**
 * One record against the table: its group with seenAt moved on (in the file too), or undefined with the
 * record removed. Removing it leaves the processes alone; when some are left in a group that could not be
 * proven to be the recorded one, that is logged.
 */
export function reconcileRecord({ path, record }: ListedRecord, table: ProcessInfo[], seenAt: number, log?: Logger): RecordedGroup | undefined {
  const group = groupOf(record, table);
  if (group) return markSeen(path, group, seenAt);
  rmSync(path, { force: true });
  const strangers = table.filter((info) => info.pgid === record.pid);
  if (strangers.length && !table.some((info) => info.pid === record.pid))
    log?.warn('a recorded process group lost its leader and cannot be told from another program\'s group; record removed, processes left alone', {
      pid: record.pid,
      seenAt: record.seenAt ?? record.startedAt,
      members: strangers.length,
    });
  return undefined;
}

/**
 * The group was seen with members at seenAt: the record says so from now on. The file is read again
 * first: the session may have been claimed since it was listed, and a record removed meanwhile stays removed.
 */
function markSeen(path: string, group: RecordedGroup, seenAt: number): RecordedGroup {
  const at = new Date(seenAt).toISOString();
  const current = existsSync(path) ? parseRecord(readFileSync(path, 'utf8')) : undefined;
  const same = current && current.pid === group.record.pid && current.startedAt === group.record.startedAt;
  if (same && seenAtOf(current) < seenAt) writeRecordFile(path, { ...current, seenAt: at });
  return seenAtOf(group.record) < seenAt ? { ...group, record: { ...group.record, seenAt: at } } : group;
}

function seenAtOf(record: AgentProcessRecord): number {
  return Date.parse(record.seenAt ?? record.startedAt);
}

/** ps gives a start to the second, rounded down: a process counts as started before `at` only when its whole second is. */
function startedBefore(info: ProcessInfo, at: number): boolean {
  return Date.parse(info.startedAt) + 1000 <= at;
}

/** The records on disk, before any process table is taken. */
export function listRecords(stateDir: string, log?: Logger): ListedRecord[] {
  const dir = join(stateDir, RECORDS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((file) => {
    if (!file.isFile() || !/^\d+\.json$/.test(file.name)) return [];
    const path = join(dir, file.name);
    const record = parseRecord(readFileSync(path, 'utf8'));
    if (!record) {
      log?.warn('could not read an agent process record, left alone', { path });
      return [];
    }
    return [{ path, record }];
  });
}

/** The live members of a recorded group, or undefined when the record no longer names a live group. */
export function groupOf(record: AgentProcessRecord, table: ProcessInfo[]): RecordedGroup | undefined {
  const byPid = table.find((info) => info.pid === record.pid);
  // Another process has the pid now. It cannot be in the old group either: a group id is not handed
  // out again while the group has members.
  if (byPid && byPid.startedAt !== record.startedAt) return undefined;
  const inGroup = table.filter((info) => info.pgid === record.pid);
  // Without its leader, the group is the recorded one only if a member has been in it since the recorded
  // group was last seen alive: then it never emptied, and its number was never handed out again.
  if (!byPid && !inGroup.some((info) => startedBefore(info, seenAtOf(record)))) return undefined;
  const seen = new Set<number>();
  const members: ProcessInfo[] = [];
  const add = (info: ProcessInfo) => {
    if (seen.has(info.pid)) return;
    seen.add(info.pid);
    members.push(info);
    for (const child of table) if (child.ppid === info.pid) add(child);
  };
  if (byPid) add(byPid);
  for (const info of inGroup) add(info);
  if (members.length === 0) return undefined;
  return { record, ...(byPid && { leader: byPid }), members };
}

/**
 * Resolves once nothing is left of what the previous process of this dispatcher started. Goes by the
 * records in state_dir; a group is only ended when nobody holds it: its leader is gone, or its parent
 * is launchd (the dispatcher that started it is gone). A group whose leader still has another parent
 * belongs to a dispatcher that is alive and is left alone. Never by pid or command line alone: only the
 * records say which groups are this dispatcher's (B10 removed the older way, which went by the pids of the
 * event log's files).
 */
export async function reapOrphans(
  stateDir: string,
  log: Logger,
  graceMs = GRACE_MS,
): Promise<void> {
  const recorded = listRecords(stateDir, log);
  const seenAt = Date.now();
  const table = processTable();
  const groups = recorded.flatMap((entry) => {
    const { path, record } = entry;
    const group = reconcileRecord(entry, table, seenAt, log);
    if (!group) return [];
    if (group.leader && group.leader.ppid !== 1) {
      log.warn('a recorded agent process group still has its parent, left alone', { pid: record.pid, parent: group.leader.ppid });
      return [];
    }
    if (includesSelf(group)) {
      log.warn('a recorded agent process group has this dispatcher in it, left alone', { pid: record.pid });
      return [];
    }
    return [{ path, group }];
  });
  await Promise.all(
    groups.map(async ({ path, group }) => {
      log.info('ending an agent process group the previous dispatcher left running', {
        sessionId: group.record.sessionId,
        pid: group.record.pid,
        leaderAlive: group.leader !== undefined,
        members: group.members.length,
      });
      if (await endGroup(group, graceMs)) rmSync(path, { force: true });
      else log.warn('an agent process group is still there after SIGKILL', { pid: group.record.pid });
    }),
  );
}

/** This dispatcher is in the group, or a member is launchd: it must never be signalled. */
function includesSelf(group: RecordedGroup): boolean {
  return group.record.pid === process.pid || group.members.some((info) => info.pid === process.pid || info.pid <= 1);
}

/**
 * SIGTERM to the group and every member, SIGKILL to what is left after graceMs, including members
 * that appeared meanwhile. Tells whether the whole group is gone. Throws for a group this dispatcher is in.
 */
export async function endGroup(group: RecordedGroup, graceMs = GRACE_MS): Promise<boolean> {
  if (includesSelf(group)) throw new Error(`refusing to signal process group ${group.record.pid}: this dispatcher is in it`);
  const { pid } = group.record;
  signal(-pid, 'SIGTERM');
  for (const info of group.members) signal(info.pid, 'SIGTERM');
  await gone(group.members.map((info) => info.pid), graceMs);
  let left = groupOf(group.record, processTable());
  if (!left) return true;
  signal(-pid, 'SIGKILL');
  for (const info of left.members) signal(info.pid, 'SIGKILL');
  await gone(left.members.map((info) => info.pid), KILL_WAIT_MS);
  left = groupOf(group.record, processTable());
  return left === undefined;
}

/** Waits until none of the processes is left, at most timeoutMs. Tells whether they are all gone. */
async function gone(pids: number[], timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (pids.some(alive)) {
    if (Date.now() >= deadline) return false;
    await Bun.sleep(25);
  }
  return true;
}

const PS_COLUMNS = 'pid=,ppid=,pgid=,lstart=,time=,rss=,command=';
// lstart is five words in the C locale: `Sun Nov 15 13:21:15 2026`.
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d\d):(\d\d):(\d\d)\s+(\d{4})\s+(\S+)\s+(\d+)\s?(.*)$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// lstart in UTC, read as UTC: the runtime's own time zone may differ from the system's (bun test sets
// UTC for JavaScript only), and a local time is ambiguous around a DST change.
const PS_ENV = { ...process.env, LC_ALL: 'C', TZ: 'UTC' };

/** The whole process table, read synchronously: for startup and process.end. */
export function processTable(): ProcessInfo[] {
  return parseProcessTable(Bun.spawnSync(['/bin/ps', '-axww', '-o', PS_COLUMNS], { env: PS_ENV }).stdout.toString());
}

/** The whole process table without blocking: `ps` takes about 100 ms with a thousand processes. */
export async function readProcessTable(): Promise<ProcessInfo[]> {
  const ps = Bun.spawn(['/bin/ps', '-axww', '-o', PS_COLUMNS], { env: PS_ENV, stdout: 'pipe', stderr: 'ignore' });
  const output = await new Response(ps.stdout).text();
  await ps.exited;
  return parseProcessTable(output);
}

function parseProcessTable(output: string): ProcessInfo[] {
  return output.split('\n').flatMap((line) => {
    const match = PS_LINE.exec(line);
    if (!match) return [];
    const [, pid, ppid, pgid, month, day, hours, minutes, seconds, year, time, rss, command] = match;
    const startedAt = utcTime(year!, month!, day!, hours!, minutes!, seconds!);
    if (!startedAt) return [];
    return [{
      pid: Number(pid), ppid: Number(ppid), pgid: Number(pgid), startedAt,
      cpuSeconds: cpuSeconds(time!), rssBytes: Number(rss) * 1024, command: command!,
    }];
  });
}

function utcTime(year: string, month: string, day: string, hours: string, minutes: string, seconds: string): string | undefined {
  const index = MONTHS.indexOf(month);
  if (index < 0) return undefined;
  return new Date(Date.UTC(Number(year), index, Number(day), Number(hours), Number(minutes), Number(seconds))).toISOString();
}

/** `ps` time: `[[dd-]hh:]mm:ss.cc`, minutes may exceed 59 (`985:30.90`). */
function cpuSeconds(time: string): number {
  const [days, clock] = time.includes('-') ? time.split('-') : ['0', time];
  const parts = clock!.split(':').map(Number).reverse();
  const [secondsPart = 0, minutesPart = 0, hoursPart = 0] = parts;
  return Number(days) * 86400 + hoursPart * 3600 + minutesPart * 60 + secondsPart;
}

function startTimeOf(pid: number): string | undefined {
  const output = Bun.spawnSync(['/bin/ps', '-ww', '-o', PS_COLUMNS, '-p', String(pid)], { env: PS_ENV }).stdout.toString();
  return parseProcessTable(output).find((info) => info.pid === pid)?.startedAt;
}

function writeRecord(stateDir: string, record: AgentProcessRecord): void {
  const dir = join(stateDir, RECORDS_DIR);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeRecordFile(join(dir, `${record.pid}.json`), record);
}

function writeRecordFile(path: string, record: AgentProcessRecord): void {
  // Replace in one step: the monitor may read it at any moment.
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(record), { mode: 0o600 });
  renameSync(temporary, path);
}

function parseRecord(text: string): AgentProcessRecord | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const record = value as Partial<AgentProcessRecord> | null;
  if (!record || !Number.isSafeInteger(record.pid) || (record.pid as number) <= 1) return undefined;
  if (typeof record.startedAt !== 'string' || Number.isNaN(Date.parse(record.startedAt))) return undefined;
  const agent = agentIdSchema.safeParse(record.agent);
  if (!agent.success) return undefined;
  if (record.sessionId !== undefined && (typeof record.sessionId !== 'string' || !record.sessionId)) return undefined;
  // An unreadable seenAt is as good as none: the record then goes by its start time.
  const seenAt = typeof record.seenAt === 'string' && !Number.isNaN(Date.parse(record.seenAt)) ? record.seenAt : undefined;
  return {
    pid: record.pid!,
    startedAt: record.startedAt,
    agent: agent.data,
    ...(record.sessionId && { sessionId: record.sessionId }),
    ...(seenAt && { seenAt }),
  };
}

function descendants(table: ProcessInfo[], pid: number): number[] {
  const children = table.filter((info) => info.ppid === pid).map((info) => info.pid);
  return children.flatMap((child) => [child, ...descendants(table, child)]);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function signal(pid: number, name: 'SIGTERM' | 'SIGKILL'): void {
  try {
    process.kill(pid, name);
  } catch {
    // It exited between the look and the signal.
  }
}

/** Transport ownership is isolated per dispatcher state directory; never scan and kill all controls. */
export function recordHerdrControl(stateDir: string, pid: number, command: string): () => void {
  const dir = join(stateDir, 'herdr-controls');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, String(pid) + '.json');
  writeFileSync(path, JSON.stringify({ pid, command }), { mode: 0o600 });
  return () => rmSync(path, { force: true });
}
export async function reapHerdrOrphans(stateDir: string, log: Logger, graceMs = GRACE_MS): Promise<void> {
  const dir = join(stateDir, 'herdr-controls');
  if (!existsSync(dir)) return;
  const files = readdirSync(dir, { withFileTypes: true });
  const table = processTable();
  for (const file of files) {
    if (!file.isFile() || !/^\d+\.json$/.test(file.name)) continue;
    const path = join(dir, file.name);
    // Startup is the error boundary for corrupt ownership records; keep them for diagnosis.
    try {
      const record = JSON.parse(readFileSync(path, 'utf8'));
      if (!Number.isSafeInteger(record.pid) || typeof record.command !== 'string') throw new Error('invalid control ownership record');
      const process = table.find((entry) => entry.pid === record.pid);
      if (!process) { rmSync(path); continue; }
      if (process.ppid !== 1 || !process.command.endsWith(record.command) || !record.command.includes(' terminal session control ')) continue;
      log.info('ending a herdr control the previous dispatcher left running', { pid: process.pid });
      const tree = [process.pid, ...descendants(table, process.pid)];
      signal(process.pid, 'SIGTERM');
      await gone([process.pid], graceMs);
      for (const pid of tree.filter(alive)) signal(pid, 'SIGKILL');
      if (await gone(tree, KILL_WAIT_MS)) rmSync(path);
      else log.warn('herdr control processes survived SIGKILL', { pids: tree.filter(alive) });
    } catch (error) { log.warn('could not clean up recorded herdr control', { path, error: String(error) }); }
  }
}
