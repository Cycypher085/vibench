import { afterAll, afterEach, describe, expect, it } from 'bun:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentIdSchema } from '@vibench/protocol';
import { createLogger } from '../src/log.ts';
import { processTable, readAgentProcesses, reapOrphans, recordAgentProcess } from '../src/orphans.ts';
import { latestMemberStart, readRecord, seenAfterMembers, setSeenAt } from './support/agent-records.ts';

const dir = mkdtempSync(join(tmpdir(), 'vibench-orphans-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Stand-ins for claude: a script that starts a child (a tool it is running) and waits for it. They
// run as `sh <script>`: a new executable costs an XProtect scan on its first run.
const fakeClaude = join(dir, 'claude');
writeFileSync(fakeClaude, '#!/bin/sh\nsleep 300 &\nwait\n');
const stubbornClaude = join(dir, 'stubborn-claude');
writeFileSync(stubbornClaude, "#!/bin/sh\ntrap '' TERM\nsleep 300 &\nwait\nsleep 300\n");

const MARK = ['--permission-prompt-tool', 'stdio'];
const log = createLogger('error');
let started: number[] = [];
afterEach(() => {
  for (const pid of started) kill(pid);
  started = [];
});

function kill(pid: number) {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // already gone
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

function childrenOf(pid: number): number[] {
  const out = Bun.spawnSync(['pgrep', '-P', String(pid)]).stdout.toString();
  return out.split('\n').filter(Boolean).map(Number);
}

/** Starts a process whose parent is gone at once, the way claude is left when its dispatcher is killed. */
async function orphan(command: string, args: string[]): Promise<{ pid: number; child: number }> {
  const quoted = ['sh', command, ...args].map((part) => `'${part}'`).join(' ');
  const shell = Bun.spawnSync(['sh', '-c', `${quoted} >/dev/null 2>&1 & echo $!`]);
  const pid = Number(shell.stdout.toString().trim());
  started.push(pid);
  const child = await firstChildOf(pid);
  started.push(child);
  return { pid, child };
}

// The first run of a script that was just written can take a moment on macOS.
async function firstChildOf(pid: number): Promise<number> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const [child] = childrenOf(pid);
    if (child !== undefined) return child;
    await Bun.sleep(50);
  }
  throw new Error('the stand-in did not start its child');
}

let stateDirs = 0;
/** A state_dir of its own for each case: the records are what the reaping goes by. */
function emptyState(): string {
  const stateDir = join(dir, `state-${++stateDirs}`);
  mkdirSync(stateDir);
  return stateDir;
}

describe('没有登记的进程不动（B10 删了按进程号和命令行找的老办法）', () => {
  it('命令行和 Dispatcher 启动的 claude 一样、父进程也没了，但 state_dir 里没有它的登记：不去动它', async () => {
    const { pid, child } = await orphan(fakeClaude, MARK);
    const startedAt = Date.now();
    await reapOrphans(emptyState(), log, 300);
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(alive(pid)).toBe(true);
    expect(alive(child)).toBe(true);
  });

  it('没有登记时不做任何事，立即返回', async () => {
    const startedAt = Date.now();
    await reapOrphans(emptyState(), log, 2000);
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });
});

it('只清理本 state_dir 记录且父进程已消失的 control，不碰活父进程、非 control 或其他 Dispatcher', async () => {
  const { recordHerdrControl, reapHerdrOrphans } = await import('../src/orphans.ts');
  const args = ['--session', 'isolated', 'terminal', 'session', 'control', 'pane'];
  const stale = await orphan(stubbornClaude, args);
  const unrecorded = await orphan(stubbornClaude, args);
  const other = await orphan(stubbornClaude, ['terminal', 'read', 'pane']);
  const live = Bun.spawn(['sh', stubbornClaude, ...args], { stdout: 'ignore', stderr: 'ignore' });
  started.push(live.pid); started.push(await firstChildOf(live.pid));
  for (const [pid, argv] of [[stale.pid, args], [other.pid, ['terminal', 'read', 'pane']], [live.pid, args]] as const)
    recordHerdrControl(dir, pid, [stubbornClaude, ...argv].join(' '));
  await reapHerdrOrphans(dir, log, 100);
  expect(alive(stale.pid)).toBe(false); expect(alive(stale.child)).toBe(false);
  expect(alive(unrecorded.pid)).toBe(true); expect(alive(other.pid)).toBe(true); expect(alive(live.pid)).toBe(true);
});

// ---- process groups recorded in state_dir/agent-processes (protocol v18) ----

// A leader that starts a tool and waits for stdin to close, the way claude exits when its dispatcher is gone.
const leaderScript = join(dir, 'leader');
writeFileSync(leaderScript, '#!/bin/sh\nsleep 300 &\nread _\n');
// A leader whose tool was started by a shell that has exited: the tool's parent is launchd now.
const grandparentScript = join(dir, 'grandparent');
writeFileSync(grandparentScript, "#!/bin/sh\nsh -c 'sleep 301 &'\nexec sleep 300\n");

/** Every process of a group the test started, for afterEach: SIGKILL by pid, never by command line. */
function track(pgid: number) {
  for (const info of processTable()) if (info.pgid === pgid) started.push(info.pid);
  started.push(pgid);
}

async function membersOf(pgid: number, count: number): Promise<number[]> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const members = processTable().filter((info) => info.pgid === pgid).map((info) => info.pid);
    if (members.length >= count) return members;
    await Bun.sleep(25);
  }
  throw new Error(`group ${pgid} did not get ${count} members`);
}

/** A detached leader, child of this test: its parent is alive, like a dispatcher that still holds it. */
async function heldGroup(script: string, members: number) {
  const child = spawn('sh', [script], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
  const pid = child.pid!;
  started.push(pid);
  const all = await membersOf(pid, members);
  track(pid);
  return { pid, members: all, exitLeader: () => new Promise<void>((resolve) => { child.once('exit', () => resolve()); child.stdin!.end(); }) };
}

/** A group leader whose parent is gone already (perl setpgrp + exec behind an exited shell). */
async function orphanedGroup(script: string, members: number) {
  const shell = Bun.spawnSync(['sh', '-c', `perl -e 'setpgrp(0,0); exec @ARGV' sh '${script}' </dev/null >/dev/null 2>&1 & echo $!`]);
  const pid = Number(shell.stdout.toString().trim());
  started.push(pid);
  const all = await membersOf(pid, members);
  track(pid);
  return { pid, members: all };
}

function records(stateDir: string): string[] {
  const at = join(stateDir, 'agent-processes');
  return existsSync(at) ? readdirSync(at).sort() : [];
}

describe('按 state_dir 里的登记收进程组', () => {
  it('登记时记下组长的启动时间；登记和进程表对账得出组里活着的成员', async () => {
    const stateDir = emptyState();
    const group = await heldGroup(leaderScript, 2);
    const record = recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude', sessionId: 'ses_a' });
    expect(record).toMatchObject({ pid: group.pid, agent: 'claude', sessionId: 'ses_a' });
    expect(Number.isNaN(Date.parse(record!.startedAt))).toBe(false);
    expect(records(stateDir)).toEqual([`${group.pid}.json`]);
    const [found] = readAgentProcesses(stateDir).groups;
    // seenAt moved on with the look; the rest is as recorded.
    expect({ ...found!.record, seenAt: undefined }).toEqual({ ...record!, seenAt: undefined });
    expect(found!.leader?.pid).toBe(group.pid);
    expect(found!.members.map((info) => info.pid).sort()).toEqual([...group.members].sort());
  });

  it('组长已经退出、留下组员，最后一次看到它活着晚于组员启动：启动时把组员收掉，确认整组没了才删登记', async () => {
    const stateDir = emptyState();
    const group = await heldGroup(leaderScript, 2);
    recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude', sessionId: 'ses_a' });
    seenAfterMembers(stateDir, group.pid);
    await group.exitLeader();
    const left = group.members.filter((pid) => pid !== group.pid);
    expect(left.every(alive)).toBe(true);
    await reapOrphans(stateDir, log, 300);
    expect(left.some(alive)).toBe(false);
    expect(records(stateDir)).toEqual([]);
  });

  it('中间的进程退出、孙进程被 1 号进程收养：按进程组找到它，一起收掉', async () => {
    const stateDir = emptyState();
    const group = await orphanedGroup(grandparentScript, 2);
    const adopted = async () => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const found = processTable().find((info) => info.pgid === group.pid && info.pid !== group.pid && info.ppid === 1);
        if (found) return found.pid;
        await Bun.sleep(25);
      }
      throw new Error('the grandchild was not adopted by launchd');
    };
    const grandchild = await adopted();
    started.push(grandchild);
    recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude', sessionId: 'ses_a' });
    await reapOrphans(stateDir, log, 300);
    expect(alive(group.pid)).toBe(false);
    expect(alive(grandchild)).toBe(false);
    expect(records(stateDir)).toEqual([]);
  });

  it('不理会 SIGTERM 的组员，到时限后强制结束', async () => {
    const stateDir = emptyState();
    const group = await orphanedGroup(stubbornClaude, 2);
    recordAgentProcess(stateDir, { pid: group.pid, agent: 'codex' });
    const startedAt = Date.now();
    await reapOrphans(stateDir, log, 150);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(150);
    expect(group.members.some(alive)).toBe(false);
    expect(records(stateDir)).toEqual([]);
  });

  // Every agent the protocol knows: a record nobody can read back is a group nobody ever ends.
  it.each(agentIdSchema.options)('%s 的登记能读回来，重启后进程组被结束', async (agent) => {
    const stateDir = emptyState();
    const group = await orphanedGroup(fakeClaude, 1);
    recordAgentProcess(stateDir, { pid: group.pid, agent, sessionId: 'ses_a' });
    expect(readAgentProcesses(stateDir).groups).toMatchObject([{ record: { agent, sessionId: 'ses_a' } }]);
    await reapOrphans(stateDir, log, 300);
    expect(alive(group.pid)).toBe(false);
    expect(records(stateDir)).toEqual([]);
  });

  it('进程号被别的进程占用了（启动时间对不上）：不碰它，删掉登记', async () => {
    const stateDir = emptyState();
    const group = await orphanedGroup(fakeClaude, 2);
    mkdirSync(join(stateDir, 'agent-processes'), { recursive: true });
    writeFileSync(
      join(stateDir, 'agent-processes', `${group.pid}.json`),
      JSON.stringify({ pid: group.pid, startedAt: '2026-01-01T00:00:00.000Z', agent: 'claude', sessionId: 'ses_a' }),
    );
    expect(readAgentProcesses(stateDir).groups).toEqual([]);
    expect(records(stateDir)).toEqual([]);
    writeFileSync(
      join(stateDir, 'agent-processes', `${group.pid}.json`),
      JSON.stringify({ pid: group.pid, startedAt: '2026-01-01T00:00:00.000Z', agent: 'claude', sessionId: 'ses_a' }),
    );
    await reapOrphans(stateDir, log, 300);
    expect(group.members.every(alive)).toBe(true);
    expect(records(stateDir)).toEqual([]);
  });

  it('组长的父进程还在（握着它的 Dispatcher 还活着）：不碰它，登记留着', async () => {
    const stateDir = emptyState();
    const group = await heldGroup(leaderScript, 2);
    recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude', sessionId: 'ses_a' });
    await reapOrphans(stateDir, log, 300);
    expect(group.members.every(alive)).toBe(true);
    expect(records(stateDir)).toEqual([`${group.pid}.json`]);
  });

  it('整组都已经没了：删掉登记，立即返回', async () => {
    const stateDir = emptyState();
    const group = await orphanedGroup(fakeClaude, 2);
    recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude' });
    for (const pid of group.members) kill(pid);
    while (group.members.some(alive)) await Bun.sleep(10);
    const startedAt = Date.now();
    await reapOrphans(stateDir, log, 2000);
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(records(stateDir)).toEqual([]);
  });

  it('坏的登记文件留着给人看，不影响别的登记', async () => {
    const stateDir = emptyState();
    const group = await orphanedGroup(fakeClaude, 2);
    recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude' });
    writeFileSync(join(stateDir, 'agent-processes', '123.json'), '{not json');
    await reapOrphans(stateDir, log, 300);
    expect(group.members.some(alive)).toBe(false);
    expect(records(stateDir)).toEqual(['123.json']);
  });
});

it('ps 的启动时间是真实的时刻，不随运行时的时区偏（bun test 把 JS 的时区定成 UTC，ps 用系统的）', () => {
  const self = processTable().find((info) => info.pid === process.pid)!;
  const started = Date.parse(self.startedAt);
  expect(started).toBeLessThanOrEqual(Date.now());
  expect(started).toBeGreaterThan(Date.now() - process.uptime() * 1000 - 2000);
});

describe('没有组长的进程组：只有证明得了是登记的那一组才算', () => {
  // The leader gone, the number can belong to another program's group by now: a group is only handed
  // out again once it has no members. The record's seenAt says when the recorded group was last seen
  // alive; a member started before it proves the group is still that one.

  it('证明不了（看到它活着早于组员启动、和组员启动在同一秒、旧登记没有 seenAt）：对账和启动清理都不碰进程，删掉登记', async () => {
    const stateDir = emptyState();
    const group = await heldGroup(leaderScript, 2);
    const record = recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude', sessionId: 'ses_a' })!;
    await group.exitLeader();
    const left = group.members.filter((pid) => pid !== group.pid);
    const latest = latestMemberStart(group.pid);
    // The same second as a member's start: ps gives it to the second, so which came first is unknown.
    const variants = [Date.parse(record.startedAt) - 60_000, latest + 999, undefined];
    const recordAgain = (seenAt: number | undefined) => {
      writeFileSync(join(stateDir, 'agent-processes', `${group.pid}.json`), JSON.stringify(record));
      setSeenAt(stateDir, group.pid, seenAt);
    };
    for (const seenAt of variants) {
      recordAgain(seenAt);
      expect(readAgentProcesses(stateDir).groups).toEqual([]);
      expect(records(stateDir)).toEqual([]);
      recordAgain(seenAt);
      await reapOrphans(stateDir, log, 300);
      expect(left.every(alive)).toBe(true);
      expect(records(stateDir)).toEqual([]);
    }
  });

  it('登记时记下 seenAt；对账看到组还活着，就改成取进程表之前的时间', async () => {
    const stateDir = emptyState();
    const group = await heldGroup(leaderScript, 2);
    const before = Date.now();
    const record = recordAgentProcess(stateDir, { pid: group.pid, agent: 'claude' })!;
    const recordedAt = Date.parse(readRecord(stateDir, group.pid).seenAt as string);
    expect(recordedAt).toBeGreaterThanOrEqual(before);
    expect(recordedAt).toBeLessThanOrEqual(Date.now());
    setSeenAt(stateDir, group.pid, Date.parse(record.startedAt));
    const looked = Date.now();
    const [found] = readAgentProcesses(stateDir).groups;
    const seenAt = Date.parse(readRecord(stateDir, group.pid).seenAt as string);
    expect(seenAt).toBeGreaterThanOrEqual(looked);
    expect(seenAt).toBeLessThanOrEqual(Date.now());
    expect(Date.parse(found!.record.seenAt!)).toBe(seenAt);
  });
});
