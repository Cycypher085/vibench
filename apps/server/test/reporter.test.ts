import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { WebEventBus } from '../src/bus.ts';
import { sessions, sessionItems, sessionReports, issueRuns, devices } from '../src/db/schema.ts';
import { afterIdleTurn } from '../src/domain/issue-sessions/reporter.ts';
import { ReporterService } from '../src/domain/issue-sessions/reporter.ts';
import { ReporterSettingsService } from '../src/domain/prompts.ts';
import { stageReport } from '../src/domain/issue-sessions/reports.ts';
import { issueView } from '../src/domain/issue-views/issue.ts';
import type { AgentDirectory } from '../src/domain/agent-directory.ts';
import { AgentAccess } from '../src/domain/agent-access.ts';
import { DeviceService } from '../src/domain/devices.ts';
import type { Hello } from '@vibench/protocol';
import { loadFixture } from './support/fixtures.ts';
import type { DispatcherGateway } from '../src/gateway/gateway.ts';
import { reportFixture, T, addSession } from './support/report-fixture.ts';

const emptyChanges = { commits: [], moreCommits: 0, uncommitted: [], moreUncommitted: 0 };
const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); vi.useRealTimers(); });
/** real: an AgentAccess that reads the device row, in place of the stub with a fixed path. */
function fixture(real?: AgentAccess) {
  const { db } = reportFixture();
  db.update(sessions).set({ reporterSessionId: null }).where(eq(sessions.id, 's')).run();
  db.delete(sessions).where(eq(sessions.id, 'r')).run();
  const send = vi.fn(
    async (_device: string, name: string, payload: any): Promise<any> => ({
      ok: true,
      payload:
        name === 'repo.changes'
          ? emptyChanges
          : name === 'fs.read'
            ? { content: 'summary', truncated: false }
            : { path: payload.path, size: 1 },
    }),
  );
  const online = vi.fn(() => true);
  const directory = {
    list: vi.fn(async () => ({
      agents: [
        {
          agent: 'claude',
          stale: false,
          capabilities: {},
          inspection: { installed: true, authenticated: true, models: [{ id: 'claude-sonnet-5-5', efforts: [] }] },
        },
      ],
    })),
  } as unknown as AgentDirectory;
  const access =
    real ??
    ({
      cliPath: vi.fn(() => '/home/u/.vibench/bin/vibench'),
      agentEnv: (_d: string, id: string) => ({
        VIBENCH_URL: 'http://localhost',
        VIBENCH_SESSION: id,
        VIBENCH_SESSION_AUTH: 'credential',
      }),
    } as unknown as AgentAccess);
  const followUp = vi.fn(async () => {});
  const bus = new WebEventBus();
  const createService = () => new ReporterService(db, { sendCommand: send, isOnline: online } as unknown as DispatcherGateway, bus, () => new Date(T), { info() {}, warn() {}, error() {} }, { directory, settings: new ReporterSettingsService(db), agentAccess: access, timeoutMs: 1000, followUp });
  let service = createService();
  const events: any[] = []; bus.subscribe(event => events.push(event));
  const restart = () => { service.close(); service = createService(); service.recoverAfterRestart(); };
  cleanups.push(() => { service.close(); db.$client.close(); });
  const subject = () => db.select().from(sessions).where(eq(sessions.id, 's')).get()!;
  const reporter = () => db.select().from(sessions).where(eq(sessions.id, subject().reporterSessionId!)).get()!;
  const finish = (outcome: 'completed' | 'error' = 'completed') => {
    const id = reporter().id;
    db.update(sessions).set({ status: 'running', turnActive: false }).where(eq(sessions.id, id)).run();
    db.insert(sessionItems).values({ sessionId: id, kind: 'turn_end', data: { kind: 'turn_end', outcome, subtype: outcome }, createdAt: T, updatedAt: T }).run();
    service.sideChanged(id);
  };
  const stage = (conclusion = '暂未完成', development: 'unfinished' | 'done' = 'unfinished') => db.transaction(tx => stageReport(tx, reporter(), { development, verification: 'none', conclusion }, T));
  return { db, get service() { return service; }, restart, events, send, online, access, directory, followUp, subject, reporter, finish, stage };
}

describe('Reporter lifecycle', () => {
  it('rejects rerun while working or already reporting', async () => {
    const f = fixture(); await expect(f.service.rerun('s')).rejects.toMatchObject({ code: 'report_unavailable' });
    f.db.update(sessions).set({ reportStatus: 'failed', turnActive: true }).where(eq(sessions.id, 's')).run();
    await expect(f.service.rerun('s')).rejects.toMatchObject({ code: 'report_unavailable' });
  });
  it('discards a summary read after a new input cancels the old turn', async () => {
    const f = fixture(); f.db.update(sessions).set({ summaryPath: 'old.md', summary: 'previous' }).where(eq(sessions.id, 's')).run();
    let release!: (value: any) => void;
    f.send.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const read = f.service.reread('s'); f.service.cancel('s');
    release({ ok: true, payload: { content: 'stale', truncated: false } }); await read;
    expect(f.subject().summary).toBe('previous');
  });
  it('records a thrown read failure while preserving the previous summary', async () => {
    const f = fixture(); f.db.update(sessions).set({ summaryPath: 'old.md', summary: 'previous' }).where(eq(sessions.id, 's')).run();
    f.send.mockRejectedValueOnce(new Error('connection closed')); await f.service.reread('s');
    expect(f.subject()).toMatchObject({ summaryStatus: 'failed', summaryPath: 'old.md', summary: 'previous', summaryError: 'connection closed' });
  });
  it('preserves content and path on a failed read; stores truncation on success', async () => {
    const f = fixture(); f.db.update(sessions).set({ summaryPath: 'old.md', summary: 'previous' }).where(eq(sessions.id, 's')).run();
    f.send.mockResolvedValueOnce({ ok: false, error: { code: 'path_not_found', message: 'missing', detail: 'original error' } });
    await f.service.reread('s'); expect(f.subject()).toMatchObject({ summaryPath: 'old.md', summary: 'previous', summaryStatus: 'failed', summaryError: 'original error' });
    f.send.mockResolvedValueOnce({ ok: true, payload: { content: 'partial', truncated: true } });
    await f.service.reread('s'); expect(f.subject()).toMatchObject({ summary: 'partial', summaryTruncated: true, summaryStatus: 'found', summaryError: null });
  });
  it.each(['../outside.md', '/outside.md'])('does not read an outside summary: %s', async path => {
    const f = fixture(); f.db.update(sessions).set({ summaryPath: path }).where(eq(sessions.id, 's')).run();
    await f.service.reread('s'); expect(f.send).not.toHaveBeenCalled(); expect(f.subject().summaryStatus).toBe('failed');
  });
  it('rereads a known summary without starting a Reporter', async () => {
    const f = fixture(); f.db.update(sessions).set({ summaryPath: 'kb/session.md' }).where(eq(sessions.id, 's')).run();
    await f.service.reread('s'); expect(f.subject().summary).toBe('summary'); expect(f.send).toHaveBeenCalledWith('d', 'fs.read', { path: '/repo/kb/session.md', maxBytes: 262144 });
    expect(f.send.mock.calls.filter(c => c[1] === 'session.start')).toHaveLength(0);
  });
});





it.each(['claude', 'codex'] as const)('only a tool in the completed %s turn triggers Reporter', agent => {
  const f = fixture();
  f.db.update(sessions).set({ agent, reportStatus: null }).where(eq(sessions.id, 's')).run();
  const settle = () => f.db.transaction(tx => afterIdleTurn(tx, f.subject(), null, undefined, T));
  expect(settle().reportDue).toBe(false);
  expect(f.subject().reportStatus).toBeNull();
  expect(f.db.select().from(issueRuns).get()?.attentionReason).toBe('turn_end');
  f.db.insert(sessionItems).values({ sessionId: 's', kind: 'tool_call', data: { kind: 'tool_call', toolUseId: 'echo', name: agent === 'claude' ? 'Bash' : 'exec_command', summary: 'echo ok', state: 'done' }, createdAt: T, updatedAt: T }).run();
  f.db.insert(sessionItems).values({ sessionId: 's', kind: 'turn_end', data: { kind: 'turn_end', outcome: 'completed', subtype: 'success' }, createdAt: T, updatedAt: T }).run();
  expect(settle().reportDue).toBe(true);
  f.db.update(sessions).set({ reportStatus: null, turnCount: 3 }).where(eq(sessions.id, 's')).run();
  f.db.insert(sessionItems).values({ sessionId: 's', kind: 'turn_end', data: { kind: 'turn_end', outcome: 'completed', subtype: 'success' }, createdAt: T, updatedAt: T }).run();
  expect(settle().reportDue).toBe(false);
});


