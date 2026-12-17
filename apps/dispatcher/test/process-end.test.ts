import { afterAll, afterEach, describe, expect, it, spyOn } from 'bun:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processEnd } from '../src/commands/process.ts';
import { CommandError } from '../src/errors.ts';
import { processTable, recordAgentProcess, type ProcessInfo } from '../src/orphans.ts';
import { latestMemberStart, seenAfterMembers, setSeenAt } from './support/agent-records.ts';

const dir = mkdtempSync(join(tmpdir(), 'vibench-process-end-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
// Run as `sh <script>`: a new executable costs an XProtect scan on its first run.
const oneTool = join(dir, 'one-tool');
writeFileSync(oneTool, 'sleep 300 &\nread _\n');
const waiting = join(dir, 'waiting');
writeFileSync(waiting, 'sleep 300 &\nwait\n');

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

let stateDirs = 0;
function stateDir(): string {
  const path = join(dir, `state-${++stateDirs}`);
  mkdirSync(path);
  return path;
}

async function members(pgid: number, count: number): Promise<number[]> {
  const deadline = Date.now() + 5000;
  for (;;) {
    const found = processTable().filter((info) => info.pgid === pgid).map((info) => info.pid);
    if (found.length >= count) {
      started.push(...found);
      return found;
    }
    if (Date.now() > deadline) throw new Error(`group ${pgid} did not get ${count} members`);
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

async function failure(promise: Promise<unknown>): Promise<CommandError> {
  const error = await promise.then(() => undefined, (error: unknown) => error);
  expect(error).toBeInstanceOf(CommandError);
  return error as CommandError;
}

const options = (state: string, running = new Map<number, string>()) => ({ stateDir: state, running: () => running, graceMs: 150 });

describe('process.end', () => {
  it('结束没人握着的登记过的进程组（组长已退出、留下组员），删掉登记', async () => {
    const state = stateDir();
    const child = spawn('sh', [oneTool], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    started.push(child.pid!);
    const group = await members(child.pid!, 2);
    const record = recordAgentProcess(state, { pid: child.pid!, agent: 'claude', sessionId: 'ses_a' })!;
    seenAfterMembers(state, record.pid);
    await new Promise<void>((resolve) => { child.once('exit', () => resolve()); child.stdin!.end(); });
    expect(await processEnd({ pid: record.pid, startedAt: record.startedAt }, options(state))).toEqual({});
    expect(group.some(alive)).toBe(false);
    expect(readdirSync(join(state, 'agent-processes'))).toEqual([]);
  });

  it('组长的父进程是 launchd 的（上一个 Dispatcher 留下的）也结束', async () => {
    const state = stateDir();
    const shell = Bun.spawnSync(['sh', '-c', `perl -e 'setpgrp(0,0); exec @ARGV' sh '${waiting}' </dev/null >/dev/null 2>&1 & echo $!`]);
    const pid = Number(shell.stdout.toString().trim());
    started.push(pid);
    const group = await members(pid, 2);
    const record = recordAgentProcess(state, { pid, agent: 'codex' })!;
    expect(await processEnd({ pid, startedAt: record.startedAt }, options(state))).toEqual({});
    expect(group.some(alive)).toBe(false);
  });

  it('没有这份登记、启动时间对不上、或者整组已经没了：process_not_found，不碰进程', async () => {
    const state = stateDir();
    const child = spawn('sh', [waiting], { detached: true, stdio: 'ignore' });
    started.push(child.pid!);
    await members(child.pid!, 2);
    expect((await failure(processEnd({ pid: child.pid!, startedAt: '2026-01-01T00:00:00.000Z' }, options(state)))).code).toBe('process_not_found');
    const record = recordAgentProcess(state, { pid: child.pid!, agent: 'claude' })!;
    expect((await failure(processEnd({ pid: child.pid!, startedAt: '2026-01-01T00:00:00.000Z' }, options(state)))).code).toBe('process_not_found');
    expect(alive(child.pid!)).toBe(true);
    for (const pid of started) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // already gone
      }
    }
    while (processTable().some((info) => info.pgid === child.pid)) await Bun.sleep(25);
    expect((await failure(processEnd({ pid: record.pid, startedAt: record.startedAt }, options(state)))).code).toBe('process_not_found');
    expect(existsSync(join(state, 'agent-processes', `${record.pid}.json`))).toBe(false);
  });

  it('这个 Dispatcher 还握着它（会话在运行表里，或者组长是它的子进程）：process_held，不碰进程', async () => {
    const state = stateDir();
    const child = spawn('sh', [waiting], { detached: true, stdio: 'ignore' });
    started.push(child.pid!);
    const group = await members(child.pid!, 2);
    const record = recordAgentProcess(state, { pid: child.pid!, agent: 'claude', sessionId: 'ses_a' })!;
    const payload = { pid: record.pid, startedAt: record.startedAt };
    expect((await failure(processEnd(payload, options(state)))).code).toBe('process_held');
    expect((await failure(processEnd(payload, options(state, new Map([[record.pid, 'ses_a']]))))).code).toBe('process_held');
    expect(group.every(alive)).toBe(true);
    expect(existsSync(join(state, 'agent-processes', `${record.pid}.json`))).toBe(true);
  });

  // 决定 31, review rl-p6-rev9 B5: held for a session the device store has ended, its runner stops it (stopEnded) and the
  // group is made sure of; held for a session not ended there, process_held as before.
  it('握着、但会话在设备库里已结束：交给 runner 停，再确认整组结束；没结束的照旧 process_held', async () => {
    const state = stateDir();
    const child = spawn('sh', [waiting], { detached: true, stdio: 'ignore' });
    started.push(child.pid!);
    const group = await members(child.pid!, 2);
    const record = recordAgentProcess(state, { pid: child.pid!, agent: 'claude', sessionId: 'ses_a' })!;
    const payload = { pid: record.pid, startedAt: record.startedAt };
    const held = new Map([[record.pid, 'ses_a']]);
    const asked: string[] = [];
    const notEnded = { ...options(state, held), stopEnded: async (id: string) => (asked.push(id), false) };
    expect((await failure(processEnd(payload, notEnded))).code).toBe('process_held');
    expect(group.every(alive)).toBe(true);
    const ended = { ...options(state, held), stopEnded: async (id: string) => (asked.push(id), true) };
    expect(await processEnd(payload, ended)).toEqual({});
    expect(asked).toEqual(['ses_a', 'ses_a']);
    expect(group.some(alive)).toBe(false);
    expect(existsSync(join(state, 'agent-processes', `${record.pid}.json`))).toBe(false);
  });

  // Review rl-p6-rev9 B5 (second round): the runner's stop may wait until the Agent has gone, and meanwhile members
  // of the group may exit and their pids go to other processes. The group is read again and made sure of before any
  // signal: none when nothing of it is left, only to what is still in it otherwise. Process tables of stand-ins with
  // pids above any macOS hands out, and process.kill only recorded: no real process is signalled. endGroup's own look
  // afterwards is the real table, where these pids never are.
  it('握着、已结束的会话：runner 停完重读进程表，原组没了不发信号（pid 已归别人），还剩的只对重新确认的成员发', async () => {
    const pid = 900_001;
    const member = 900_002;
    const other = 900_003;
    const startedAt = '2026-12-10T00:00:00.000Z';
    const info = (fields: Partial<ProcessInfo> & Pick<ProcessInfo, 'pid' | 'pgid'>): ProcessInfo => ({
      ppid: 1, startedAt, cpuSeconds: 0, rssBytes: 0, command: 'claude', ...fields,
    });
    const held = [
      info({ pid, ppid: process.pid, pgid: pid }),
      info({ pid: member, ppid: pid, pgid: pid }),
      info({ pid: other, ppid: pid, pgid: pid }),
    ];
    // The pid of a member that exited, now another program's in a group of its own, started after the stop.
    const taken = info({ pid: member, pgid: member, startedAt: new Date().toISOString().replace(/\.\d+Z$/, '.000Z') });
    const cases: { after: ProcessInfo[]; signalled: [number, unknown][] }[] = [
      { after: [taken], signalled: [] },
      { after: [taken, info({ pid: other, pgid: pid })], signalled: [[-pid, 'SIGTERM'], [other, 'SIGTERM']] },
    ];
    for (const { after, signalled } of cases) {
      const state = stateDir();
      mkdirSync(join(state, 'agent-processes'));
      writeFileSync(join(state, 'agent-processes', `${pid}.json`), JSON.stringify({ pid, startedAt, agent: 'claude', sessionId: 'ses_a' }));
      let table = held;
      const signals: [number, unknown][] = [];
      const kill = spyOn(process, 'kill').mockImplementation(((target: number, name?: string | number) => {
        if (name === 0 || name === undefined) throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
        signals.push([target, name]);
        return true;
      }) as typeof process.kill);
      try {
        const ended = {
          ...options(state, new Map([[pid, 'ses_a']])),
          processTable: () => table,
          stopEnded: async () => ((table = after), true),
        };
        expect(await processEnd({ pid, startedAt }, ended)).toEqual({});
      } finally {
        kill.mockRestore();
      }
      expect(signals).toEqual(signalled);
      expect(existsSync(join(state, 'agent-processes', `${pid}.json`))).toBe(false);
    }
  });

  it('组长不在、证明不了组员是原来那一组的（看到它活着早于组员启动，或旧登记没有这个时间）：process_not_found，不碰进程，删掉登记', async () => {
    for (const seenAt of ['before', 'missing'] as const) {
      const state = stateDir();
      const child = spawn('sh', [oneTool], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
      started.push(child.pid!);
      const group = await members(child.pid!, 2);
      const record = recordAgentProcess(state, { pid: child.pid!, agent: 'claude', sessionId: 'ses_a' })!;
      await new Promise<void>((resolve) => { child.once('exit', () => resolve()); child.stdin!.end(); });
      setSeenAt(state, record.pid, seenAt === 'before' ? latestMemberStart(record.pid) - 1000 : undefined);
      expect((await failure(processEnd({ pid: record.pid, startedAt: record.startedAt }, options(state)))).code).toBe('process_not_found');
      expect(group.filter((pid) => pid !== record.pid).every(alive)).toBe(true);
      expect(existsSync(join(state, 'agent-processes', `${record.pid}.json`))).toBe(false);
    }
  });
});
