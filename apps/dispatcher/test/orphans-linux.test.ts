// What is left over on Linux (L2, L3 in kb/plans/2026-12-22-device-pack.md). The stand-in processes are real, seen
// through a reader that says what Linux would: a start tick of this boot, and orphans under the user's systemd.
import { afterAll, afterEach, describe, expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processEnd } from '../src/commands/process.ts';
import { createLogger } from '../src/log.ts';
import {
  groupOf,
  holderOf,
  listRecords,
  readAgentProcesses,
  reapOrphans,
  recordAgentProcess,
  type AgentProcessRecord,
} from '../src/orphans.ts';
import { psReader, type ProcessInfo, type ProcessReader } from '../src/process-table.ts';
import { readRecord } from './support/agent-records.ts';
import { fc } from './support/property.ts';

const dir = mkdtempSync(join(tmpdir(), 'vibench-orphans-linux-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const waiting = join(dir, 'waiting');
writeFileSync(waiting, 'sleep 300 &\nwait\n');
const oneTool = join(dir, 'one-tool');
writeFileSync(oneTool, 'sleep 300 &\nread _\n');
const log = createLogger('error');

let started: number[] = [];
afterEach(() => {
  for (const pid of started) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
  started = [];
});

const SYSTEMD = 531796;
const BOOTED = Date.parse('2026-01-01T00:00:00.000Z');
const ticksOf = (at: number) => Math.floor((at - BOOTED) / 10);
const asLinux = (info: ProcessInfo): ProcessInfo => ({
  ...info,
  ppid: info.ppid === 1 ? SYSTEMD : info.ppid,
  birth: { boot: 'this-boot', ticks: ticksOf(Date.parse(info.startedAt)) },
});
const linux: ProcessReader = {
  table: () => psReader.table().map(asLinux),
  read: async () => linux.table(),
  find: (pid) => [psReader.find(pid)].flatMap((info) => (info ? [asLinux(info)] : []))[0],
  moment: () => ({ at: Date.now(), ticks: ticksOf(Date.now()) }),
};

let stateDirs = 0;
function stateDir(): string {
  const path = join(dir, `state-${++stateDirs}`);
  mkdirSync(path);
  return path;
}

async function group(script: string) {
  const child = spawn('sh', [script], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
  const pid = child.pid!;
  started.push(pid);
  const deadline = Date.now() + 5000;
  for (;;) {
    const members = psReader.table().flatMap((info) => (info.pgid === pid ? [info.pid] : []));
    if (members.length >= 2) {
      started.push(...members);
      const exited = new Promise((resolve) => child.once('exit', resolve));
      return { pid, members, exitLeader: () => (child.stdin!.end(), exited) };
    }
    if (Date.now() > deadline) throw new Error('the stand-in did not start its tool');
    await Bun.sleep(25);
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const file = (state: string, pid: number) => join(state, 'agent-processes', `${pid}.json`);
/** As if another dispatcher, `ticks` old, had recorded the group. */
function recordedBy(state: string, record: AgentProcessRecord, pid: number, ticks: number, boot = 'this-boot'): void {
  writeFileSync(file(state, record.pid), JSON.stringify({ ...record, dispatcher: { pid, birth: { boot, ticks } } }));
}

describe('a recorded group on Linux', () => {
  it('has the birth of its leader and the dispatcher that started it, and reads back the same', async () => {
    const state = stateDir();
    const { pid } = await group(waiting);
    const record = recordAgentProcess(state, { pid, agent: 'claude', sessionId: 'ses_a' }, linux)!;
    expect(record.birth).toEqual(linux.find(pid)!.birth);
    expect(record.dispatcher).toEqual({ pid: process.pid, birth: linux.find(process.pid)!.birth! });
    expect(record.seenTicks).toBe(ticksOf(Date.parse(record.seenAt!)));
    expect(listRecords(state)[0]!.record).toEqual(record);
    // The protocol names the group by a time, whatever the birth is.
    expect(new Date(record.startedAt).toISOString()).toBe(record.startedAt);
  });

  it('on macOS a record stays as it was', async () => {
    const state = stateDir();
    const { pid } = await group(waiting);
    recordAgentProcess(state, { pid, agent: 'claude', sessionId: 'ses_a' });
    expect(Object.keys(readRecord(state, pid)).sort()).toEqual(['agent', 'pid', 'seenAt', 'sessionId', 'startedAt']);
  });

  it('is left alone while the dispatcher that started it runs', async () => {
    const state = stateDir();
    const { pid, members } = await group(waiting);
    recordAgentProcess(state, { pid, agent: 'claude' }, linux);
    await reapOrphans(state, log, 150, linux);
    expect(members.every(alive)).toBe(true);
    expect(existsSync(file(state, pid))).toBe(true);
  });

  it.each([
    ['its pid is free', 900_001, 5, 'this-boot'],
    ['its pid belongs to a later process', process.pid, 5, 'this-boot'],
  ])('is ended once that dispatcher is gone (%s), though its parent is not pid 1', async (_, holder, ticks, boot) => {
    const state = stateDir();
    const { pid, members } = await group(waiting);
    recordedBy(state, recordAgentProcess(state, { pid, agent: 'claude' }, linux)!, holder, ticks, boot);
    expect(linux.find(pid)!.ppid).not.toBe(1);
    await reapOrphans(state, log, 150, linux);
    expect(members.some(alive)).toBe(false);
    expect(existsSync(file(state, pid))).toBe(false);
  });

  it('without the dispatcher in its record goes by its parent, as before', async () => {
    const state = stateDir();
    const { pid, members } = await group(waiting);
    const { dispatcher: _, ...record } = recordAgentProcess(state, { pid, agent: 'claude' }, linux)!;
    writeFileSync(file(state, pid), JSON.stringify(record));
    await reapOrphans(state, log, 150, linux);
    expect(members.every(alive)).toBe(true);
    const orphan: ProcessReader = {
      ...linux,
      table: () => linux.table().map((info) => (info.pid === pid ? { ...info, ppid: 1 } : info)),
    };
    await reapOrphans(state, log, 150, orphan);
    expect(members.some(alive)).toBe(false);
  });

  it('is not the one whose pid it has when the start tick or the boot differs: record removed, processes left alone', async () => {
    for (const birth of [{ boot: 'this-boot', ticks: 5 }, { boot: 'an-earlier-boot' }]) {
      const state = stateDir();
      const { pid, members } = await group(waiting);
      const record = recordAgentProcess(state, { pid, agent: 'claude' }, linux)!;
      recordedBy(state, { ...record, birth: { ...record.birth!, ...birth } }, 900_001, 5);
      await reapOrphans(state, log, 150, linux);
      expect(members.every(alive)).toBe(true);
      expect(existsSync(file(state, pid))).toBe(false);
    }
  });

  it('whose leader has exited can be ended from the device page while its dispatcher runs', async () => {
    const state = stateDir();
    const tool = await group(oneTool);
    const record = recordAgentProcess(state, { pid: tool.pid, agent: 'claude' }, linux)!;
    await Bun.sleep(1100 - (Date.now() % 1000)); // the stand-in reader has births to the second
    readAgentProcesses(state, log, linux);
    await tool.exitLeader();
    const [found] = readAgentProcesses(state, log, linux).groups;
    expect(found!.leader).toBeUndefined();
    expect(holderOf(found!, linux.table())).toBeUndefined();
    const options = { stateDir: state, running: () => new Map(), graceMs: 150, processTable: linux.table };
    expect(await processEnd({ pid: tool.pid, startedAt: record.startedAt }, options)).toEqual({});
    expect(tool.members.some(alive)).toBe(false);
  });

  it('that another living dispatcher holds is refused: process_held', async () => {
    const state = stateDir();
    const { pid, members } = await group(waiting);
    const record = recordAgentProcess(state, { pid, agent: 'claude' }, linux)!;
    // The leader's parent is this test, so stand in for the case where it is not the dispatcher that is asked.
    const table = () => linux.table().map((info) => (info.pid === pid ? { ...info, ppid: SYSTEMD } : info));
    const options = { stateDir: state, running: () => new Map(), graceMs: 150, processTable: table };
    const end = processEnd({ pid, startedAt: record.startedAt }, options);
    await end.then(
      () => expect.unreachable(),
      (error: { code: string }) => expect(error.code).toBe('process_held'),
    );
    expect(members.every(alive)).toBe(true);
  });
});

describe('a group without its leader, on Linux', () => {
  it('is the recorded one exactly when a member of the same boot had started before it was last seen, whatever the clock says', () => {
    const ticks = fc.integer({ min: 1, max: 1_000_000 });
    const time = fc.integer({ min: BOOTED, max: BOOTED + 10 ** 11 }).map((at) => new Date(at).toISOString());
    fc.assert(
      fc.property(ticks, ticks, fc.boolean(), time, time, time, (seenTicks, memberTicks, sameBoot, a, b, c) => {
        const record: AgentProcessRecord = {
          pid: 40,
          agent: 'claude',
          startedAt: a,
          birth: { boot: 'x', ticks: 1 },
          seenAt: b,
          seenTicks,
        };
        const member: ProcessInfo = {
          pid: 41,
          ppid: SYSTEMD,
          pgid: 40,
          startedAt: c,
          birth: { boot: sameBoot ? 'x' : 'y', ticks: memberTicks },
          cpuSeconds: 0,
          rssBytes: 0,
          command: 'sleep',
        };
        expect(groupOf(record, [member]) !== undefined).toBe(sameBoot && memberTicks < seenTicks);
      }),
    );
  });
});
