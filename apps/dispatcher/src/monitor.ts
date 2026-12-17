// Samples the Agent process groups this dispatcher recorded in its state_dir, itself and the machine,
// every 30 seconds, for monitor.state (protocol v18). Observations only: whether a group is working,
// idle or belongs to no session is for the server to say.
import { existsSync, statfsSync } from 'node:fs';
import { cpus, loadavg, totalmem } from 'node:os';
import { dirname } from 'node:path';
import type { MemPressure, MonitoredProcess, MonitorStateMessage } from '@vibench/protocol';
import type { Logger } from './log.ts';
import { listRecords, readProcessTable, reconcileRecords, type ProcessInfo, type RecordedGroup } from './orphans.ts';

const MONITOR_TIMING = { sampleMs: 30_000 };
export type MonitorTiming = typeof MONITOR_TIMING;

export interface ProcessMonitorOptions {
  stateDir: string;
  /** The disk reported is the volume this path is on. */
  vibenchHome: string;
  /** The sessions running in this dispatcher: process group id → session id. */
  running: () => Map<number, string>;
  timing?: Partial<MonitorTiming>;
  log?: Logger;
  /** Tests only. */
  processTable?: () => Promise<ProcessInfo[]>;
  machine?: () => Promise<MonitorStateMessage['machine']>;
  now?: () => number;
}

const COMMAND_LIMIT = 200;
/** When this process started, for monitor.state's dispatcher.startedAt. */
const STARTED_AT = new Date(Date.now() - process.uptime() * 1000).toISOString();

interface Previous {
  at: number;
  /** `pid@startedAt` of every member seen → its CPU seconds then. */
  cpu: Map<string, number>;
  /** `pid@startedAt` of every group seen. */
  groups: Set<string>;
}

/** Shaped like HerdrBridge: `latest` and `onChange`; the dispatcher sends each sample, and the latest on ready. */
export class ProcessMonitor {
  onChange?: (state: MonitorStateMessage) => unknown;
  private current?: MonitorStateMessage;
  private previous?: Previous;
  private timer?: ReturnType<typeof setInterval>;
  private sampling?: Promise<unknown>;
  private readonly timing: MonitorTiming;
  private readonly now: () => number;

  constructor(private readonly options: ProcessMonitorOptions) {
    this.timing = { ...MONITOR_TIMING, ...options.timing };
    this.now = options.now ?? Date.now;
  }

  get latest(): MonitorStateMessage | undefined {
    return this.current;
  }

  /** Samples now, then every sampleMs. */
  start(): void {
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), this.timing.sampleMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    await this.sampling;
  }

  /** The error boundary of the periodic sample: a failed one is logged, the next one comes as usual. */
  private tick(): void {
    if (this.sampling) return;
    this.sampling = this.sample()
      .then((state) => this.onChange?.(state))
      .catch((error: unknown) =>
        this.options.log?.warn('could not sample processes and the machine', { error: String(error) }),
      )
      .finally(() => (this.sampling = undefined));
  }

  async sample(): Promise<MonitorStateMessage> {
    const { stateDir } = this.options;
    // The records first: one written after the table was taken would look gone (orphans.ts).
    const listed = listRecords(stateDir, this.options.log);
    // Wall-clock, unlike `at`: it is compared with the start times ps gives (orphans.ts).
    const seenAt = Date.now();
    const [table, machine] = await Promise.all([
      listed.length ? (this.options.processTable ?? readProcessTable)() : Promise.resolve([]),
      (this.options.machine ?? (() => readMachine(this.options.vibenchHome)))(),
    ]);
    const at = this.now();
    const groups = reconcileRecords(listed, table, seenAt, this.options.log);
    const running = this.options.running();
    const previous = this.previous;
    const processes = groups.flatMap((group) => {
      const sessionId = group.record.sessionId ?? running.get(group.record.pid);
      const held = running.has(group.record.pid) || group.leader?.ppid === process.pid;
      // A probe still running lives for seconds; only one nobody holds any more is worth reporting.
      if (held && sessionId === undefined) return [];
      return [observe(group, sessionId, held, previous, at)];
    });
    this.previous = {
      at,
      cpu: new Map(groups.flatMap((group) => group.members.map((info) => [key(info), info.cpuSeconds] as const))),
      groups: new Set(groups.map((group) => key(group.record))),
    };
    const state: MonitorStateMessage = {
      kind: 'monitor.state',
      at: new Date(at).toISOString(),
      dispatcher: {
        pid: process.pid,
        startedAt: STARTED_AT,
        rssBytes: process.memoryUsage().rss,
      },
      machine,
      processes,
    };
    this.current = state;
    return state;
  }
}

function observe(
  group: RecordedGroup,
  sessionId: string | undefined,
  held: boolean,
  previous: Previous | undefined,
  at: number,
): MonitoredProcess {
  const { record, leader, members } = group;
  const oldest = leader ?? [...members].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.pid - b.pid)[0]!;
  return {
    pid: record.pid,
    startedAt: record.startedAt,
    agent: record.agent,
    ...(sessionId !== undefined && { sessionId }),
    held,
    leaderAlive: leader !== undefined,
    members: members.length,
    rssBytes: members.reduce((sum, info) => sum + info.rssBytes, 0),
    cpuPercent: cpuPercent(group, previous, at),
    command: oldest.command.slice(0, COMMAND_LIMIT),
  };
}

/**
 * The CPU time the members used since the previous sample, over its interval: `ps` %cpu is a decaying
 * average over the process's life, not what it uses now. A member that started since then counts with
 * all of its time; members that exited meanwhile are not counted. null on the first sample of a group.
 */
function cpuPercent(group: RecordedGroup, previous: Previous | undefined, at: number): number | null {
  if (!previous || !previous.groups.has(key(group.record)) || at <= previous.at) return null;
  const since = new Date(previous.at - 1000).toISOString();
  const used = group.members.reduce((sum, info) => {
    const before = previous.cpu.get(key(info));
    if (before !== undefined) return sum + Math.max(0, info.cpuSeconds - before);
    return info.startedAt >= since ? sum + info.cpuSeconds : sum;
  }, 0);
  return Math.round((used / ((at - previous.at) / 1000)) * 1000) / 10;
}

function key(info: { pid: number; startedAt: string }): string {
  return `${info.pid}@${info.startedAt}`;
}

const PRESSURE: Record<string, MemPressure> = { '1': 'normal', '2': 'warn', '4': 'critical' };

/**
 * Load, cores, memory and the disk of the Vibench home. Memory used is Activity Monitor's "Memory Used":
 * app memory (pageable internal − purgeable) + wired + compressed (pages the compressor occupies). macOS
 * lends free memory to caches, so this is near the total most of the time; the pressure says whether it
 * matters. Either is null when sysctl or vm_stat could not be read.
 */
export async function readMachine(vibenchHome: string): Promise<MonitorStateMessage['machine']> {
  const [sysctl, vmStat] = await Promise.all([
    output([
      '/usr/sbin/sysctl',
      '-n',
      'hw.pagesize',
      'vm.page_pageable_internal_count',
      'vm.page_purgeable_count',
      'kern.memorystatus_vm_pressure_level',
    ]),
    output(['/usr/bin/vm_stat']),
  ]);
  const [pageSize, internal, purgeable, pressure] = (sysctl ?? '')
    .trim()
    .split('\n')
    .map((line) => line.trim());
  const wired = vmStat && /Pages wired down:\s+(\d+)/.exec(vmStat)?.[1];
  const compressor = vmStat && /Pages occupied by compressor:\s+(\d+)/.exec(vmStat)?.[1];
  const pages = [pageSize, internal, purgeable, wired, compressor].map((value) =>
    value && /^\d+$/.test(value) ? Number(value) : undefined,
  );
  const [size, app, purge, wire, compressed] = pages;
  const memUsedBytes =
    size !== undefined && app !== undefined && purge !== undefined && wire !== undefined && compressed !== undefined
      ? (app - purge + wire + compressed) * size
      : null;
  const [load1, load5, load15] = loadavg();
  const disk = statfsSync(existingAncestor(vibenchHome));
  return {
    cpuCount: cpus().length,
    load1: round(load1!),
    load5: round(load5!),
    load15: round(load15!),
    memTotalBytes: totalmem(),
    memUsedBytes,
    memPressure: (pressure && PRESSURE[pressure]) || null,
    diskTotalBytes: disk.blocks * disk.bsize,
    diskFreeBytes: disk.bavail * disk.bsize,
  };
}

/** The path, or its nearest parent that exists: a Vibench home not created yet is still on that volume. */
function existingAncestor(path: string): string {
  let at = path;
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
  return at;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** stdout of a command that exited 0, undefined otherwise. */
async function output(command: string[]): Promise<string | undefined> {
  const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'ignore', env: { ...process.env, LC_ALL: 'C' } });
  const text = await new Response(child.stdout).text();
  return (await child.exited) === 0 ? text : undefined;
}
