// 第 6 期 6BC·B7: what reads the Issues' sessions beside the Issue pages, on the device engine
// (kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md「逻辑变动」6BC「按前缀分流的七处」,「交付和验」B7): the
// device page counts a session once, the process monitor lists an Issue session's process, the quota names the session
// that saw it.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Device, DeviceMonitor } from '@vibench/http';
import type { MonitoredProcess, MonitorStateMessage } from '@vibench/protocol';
import { describe, expect, it } from '@vibench/test-kit';
import { agentQuota, sessions } from '../src/db/schema.ts';
import { callManagement } from '../src/relay/rpc.ts';
import quota from './fixtures/device-quota.json';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import {
  type TestServer,
  createIssue,
  createProject,
  removeAfter,
  startSession,
  startTestServer,
  waitFor,
} from './support/harness.ts';
import { CWD, factsNow, startsOnDevice, turnOver } from './support/issue-bench.ts';
import { stopsSessions } from './support/queue.ts';

const paths = () => {
  const dir = mkdtempSync(join(tmpdir(), 'b7-surfaces-'));
  removeAfter(dir);
  return { dbPath: join(dir, 'db.sqlite'), relayStateDir: join(dir, 'relay') };
};

interface Bed {
  s: TestServer;
  dispatcher: FakeDispatcher;
  deviceId: string;
  at: { dbPath: string; relayStateDir: string };
}

/** A server with a database file and the owner socket (the emergency stop's way in). */
async function bed(): Promise<Bed> {
  const at = paths();
  const s = await startTestServer({ ...at }, undefined, { agentSessions: { tickMs: 0 } });
  const dispatcher = await s.connectDispatcher({
    prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
  });
  stopsSessions(dispatcher);
  const deviceId = (await s.api.get<{ devices: Device[] }>('/api/devices')).body.devices[0]!.id;
  return { s, dispatcher, deviceId, at };
}

/** A running Issue on the device engine: its start answered once the device said it started. */
async function runningOnDevice(b: Bed) {
  const project = await createProject(b.s, CWD);
  const issue = await createIssue(b.s, project.id);
  const before = b.dispatcher.commandsNamed('session.start').length;
  const response = b.s.api.post(`/api/issues/${issue.id}/start`, {});
  const sessionId = await startsOnDevice({ s: b.s, dispatcher: b.dispatcher } as never, before);
  expect((await response).status).toBe(200);
  await waitFor(() => factsNow({ s: b.s } as never, sessionId).status === 'running', 'running on the replica');
  await turnOver({ s: b.s, dispatcher: b.dispatcher }, sessionId);
  return { issueId: issue.id as string, sessionId };
}

const deviceOf = async (b: Bed) => (await b.s.api.get<{ device: Device }>(`/api/devices/${b.deviceId}`)).body.device;

describe('设备页的运行中会话数：一条会话只算一次', () => {

  it('数代理的，业务行不再算一次', async () => {
    const b = await bed();
    await runningOnDevice(b);
    expect((await deviceOf(b)).runningSessions).toBe(1);
  });

  it('会话已结束：0；升级前留在旧表里还标着运行的行也不算', async () => {
    const b = await bed();
    const { sessionId, issueId } = await runningOnDevice(b);
    await callManagement(b.at.relayStateDir, { command: 'stop_session', sessionId, dbPath: b.at.dbPath });
    expect(factsNow({ s: b.s } as never, sessionId).status).toBe('ended');
    // A row of the old tables from before the switch, frozen as running.
    const at = b.s.clock.now().toISOString();
    b.s.runtime.db
      .insert(sessions)
      .values({
        id: 'ses_from_before',
        issueId,
        deviceId: b.deviceId,
        cwd: CWD,
        prompt: '旧的',
        planMode: false,
        name: 'default',
        role: 'coding',
        source: 'start',
        status: 'running',
        createdAt: at,
        updatedAt: at,
      })
      .run();
    expect((await deviceOf(b)).runningSessions).toBe(0);
  });
});

let nextPid = 70_000;
function group(sessionId: string): MonitoredProcess {
  return {
    pid: ++nextPid,
    startedAt: '2026-12-10T09:00:00.000Z',
    agent: 'claude',
    held: true,
    leaderAlive: true,
    members: 3,
    rssBytes: 300_000_000,
    cpuPercent: 4.5,
    command: 'claude --output-format stream-json',
    sessionId,
  };
}

function state(processes: MonitoredProcess[]): MonitorStateMessage {
  return {
    kind: 'monitor.state',
    at: new Date().toISOString(),
    dispatcher: { pid: 4242, startedAt: '2026-12-10T08:00:00.000Z', rssBytes: 90_000_000 },
    machine: {
      cpuCount: 10,
      load1: 2.5,
      load5: 2,
      load15: 1.5,
      memTotalBytes: 32 * 1024 ** 3,
      memUsedBytes: 28 * 1024 ** 3,
      memPressure: 'normal',
      diskTotalBytes: 1000 * 1024 ** 3,
      diskFreeBytes: 400 * 1024 ** 3,
    },
    processes,
  };
}

describe('进程监控', () => {
  it('新路上 Issue 会话的进程列在清单里，联到会话和 Issue，不进未归属', async () => {
    const b = await bed();
    const { sessionId, issueId } = await runningOnDevice(b);
    const process = group(sessionId);
    const before = b.s.runtime.monitor.received(b.deviceId);
    b.dispatcher.send(state([process]));
    await waitFor(() => b.s.runtime.monitor.received(b.deviceId) > before || undefined, 'monitor.state');

    const monitor = (await b.s.api.get<{ monitor: DeviceMonitor }>(`/api/devices/${b.deviceId}/monitor`)).body.monitor;
    expect(monitor.unattributed).toEqual([]);
    expect(monitor.processes).toEqual([
      expect.objectContaining({ pid: process.pid, session: expect.objectContaining({ id: sessionId, issueId }) }),
    ]);
  });
});

describe('额度的观测', () => {
  it('新路的 Issue 会话报的额度记着这条会话', async () => {
    const b = await bed();
    const { sessionId } = await runningOnDevice(b);
    b.dispatcher.emitMessage(sessionId, quota.claude);
    const rows = await waitFor(() => {
      const found = b.s.runtime.db.select().from(agentQuota).all();
      return found.length ? found : undefined;
    }, 'the quota');
    expect(rows.every((row) => row.sessionId === sessionId)).toBe(true);
  });
});
