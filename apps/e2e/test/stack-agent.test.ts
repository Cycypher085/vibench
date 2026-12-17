import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { stateDir } from '../src/dispatcher.ts';
import { STACK_DEVICE, Stack } from '../src/stack.ts';

const sessionId = 'as_worker';
let recordToRemove: string | undefined;

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    readFileSync(...args: Parameters<typeof fs.readFileSync>) {
      if (recordToRemove !== undefined && args[0] === recordToRemove) {
        fs.unlinkSync(recordToRemove);
        recordToRemove = undefined;
      }
      return fs.readFileSync(...args);
    },
  };
});

it('stack agent kill only signals a live group registered to the requested session', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-stack-agent-')));
  const run = { root };
  const log = vi.fn();
  const dispatcher = { running: true, pid: process.pid };
  const stack: Stack = Object.assign(Object.create(Stack.prototype), { run, dispatcher, log });
  const records = join(stateDir(run, STACK_DEVICE), 'agent-processes');
  const agent = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { detached: true });
  const exited = once(agent, 'exit');
  await once(agent, 'spawn');
  const pid = agent.pid!;
  const kill = vi.spyOn(process, 'kill');
  try {
    mkdirSync(records, { recursive: true });
    const record = join(records, `${pid}.json`);
    writeFileSync(record, JSON.stringify({ pid, sessionId: 'as_other', startedAt: '2000-01-01T00:00:00.000Z' }));
    expect(() => stack.killAgent(sessionId)).toThrow('没有登记');
    expect(kill).not.toHaveBeenCalled();

    writeFileSync(record, JSON.stringify({ pid, sessionId, startedAt: '2000-01-01T00:00:00.000Z' }));
    expect(() => stack.killAgent(sessionId)).toThrow('启动时间');
    expect(kill).not.toHaveBeenCalled();

    const ps = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], {
      env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, encoding: 'utf8',
    });
    expect(ps.status).toBe(0);
    const startedAt = new Date(`${ps.stdout.trim()} UTC`).toISOString();
    writeFileSync(record, JSON.stringify({ pid, sessionId, startedAt }));
    dispatcher.pid = 1;
    expect(() => stack.killAgent(sessionId)).toThrow('父进程');
    expect(kill).not.toHaveBeenCalled();

    dispatcher.pid = process.pid;
    const otherPid = pid + 1;
    const otherRecord = join(records, `${otherPid}.json`);
    writeFileSync(otherRecord, JSON.stringify({ pid: otherPid, sessionId: 'as_other', startedAt }));
    recordToRemove = otherRecord;
    expect(stack.killAgent(sessionId)).toEqual({ pid });
    expect(recordToRemove).toBeUndefined();
    expect(kill.mock.calls).toEqual([[-pid, 'SIGKILL']]);
    await expect(exited).resolves.toEqual([null, 'SIGKILL']);
    expect(log).toHaveBeenCalledWith('agent killed', { sessionId, pid });
  } finally {
    recordToRemove = undefined;
    kill.mockRestore();
    if (agent.exitCode === null && agent.signalCode === null) agent.kill('SIGKILL');
    await exited;
    rmSync(root, { recursive: true, force: true });
  }
});

it('stack agent kill returns 404 when the target registration disappears before it is read', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-stack-agent-')));
  const run = { root };
  const dispatcher = { running: true, pid: process.pid };
  const stack: Stack = Object.assign(Object.create(Stack.prototype), { run, dispatcher });
  const records = join(stateDir(run, STACK_DEVICE), 'agent-processes');
  const kill = vi.spyOn(process, 'kill').mockReturnValue(true);
  try {
    mkdirSync(records, { recursive: true });
    const record = join(records, '2.json');
    writeFileSync(record, JSON.stringify({ pid: 2, sessionId, startedAt: '2000-01-01T00:00:00.000Z' }));
    recordToRemove = record;

    expect(() => stack.killAgent(sessionId)).toThrow(
      expect.objectContaining({
        status: 404,
        message: expect.stringContaining('没有登记'),
      }),
    );
    expect(recordToRemove).toBeUndefined();
    expect(kill).not.toHaveBeenCalled();
  } finally {
    recordToRemove = undefined;
    kill.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});
