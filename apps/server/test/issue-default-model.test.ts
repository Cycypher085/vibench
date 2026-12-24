import type { AgentEntry } from '@vibench/http';
import type { AgentInspection } from '@vibench/protocol';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issueRuns, sessionReports, sessions, sideAgentSettings } from '../src/db/schema.ts';
import type { AgentDirectory } from '../src/domain/agent-directory.ts';
import { lastKnownSelection, resolveSelection } from '../src/domain/agent-selection.ts';
import { BUILT_IN_EXECUTION } from '../src/domain/issue-sessions/follow-ups.ts';
import { appliedReport } from './support/applied-report.ts';
import { startedBy } from './support/engine.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { createIssue, createProject, startTestServer, type TestServer, waitFor } from './support/harness.ts';
import { type Bench, bench, factsNow, startedIssue } from './support/issue-bench.ts';
import { emitPlan, planVersionPath } from './support/plans.ts';
import { stopsSessions } from './support/queue.ts';
import { reporterStarts, reportingBench, turnReported } from './support/report-over-http.ts';

// Where no model was chosen an Issue runs the newest Opus the device has, and the Reporter the newest Sonnet: the
// name is kept without a version (opus, sonnet) and becomes a model only as a session opens
// (kb/plans/2026-12-23-issue-default-model). A model chosen with its version stays that one.

const FULL = ['low', 'high', 'xhigh', 'max'];
const model = (id: string, efforts = FULL) => ({
  id,
  displayName: id,
  isDefault: false,
  efforts,
  ...(efforts.includes('high') && { defaultEffort: 'high' }),
});
const opus = (version: string, efforts?: string[]) => model(`claude-opus-${version}`, efforts);
const V55 = [opus('5-5'), model('claude-sonnet-5-5')];
const V56 = [...V55, opus('5-6'), model('claude-sonnet-5-6')];
const V57 = [...V56, opus('5-7')];

type Models = AgentInspection['models'];
/** What claude has on the device from now on, on the subscription and with an API key. */
function offers(dispatcher: FakeDispatcher, models: Models, api: Models = models) {
  dispatcher.on('agent.inspect', ({ name, payload: { agent, claudeAuth } }) => ({
    kind: 'result',
    name,
    ok: true,
    payload: {
      agent,
      installed: true,
      authenticated: true,
      models: agent !== 'claude' ? [model('gpt-6.1-sol')] : claudeAuth?.mode === 'api_key' ? api : models,
    },
  }));
}

async function setup(models: Models, options: Parameters<typeof startTestServer>[0] = {}) {
  const server = await startTestServer(options);
  const dispatcher = await server.connectDispatcher();
  stopsSessions(dispatcher);
  offers(dispatcher, models);
  const project = await createProject(server);
  /** Vibench reads the device's models again, as 刷新模型目录 does. */
  const learns = async (next: Models) => {
    offers(dispatcher, next);
    await server.api.get(`/api/devices/${project.deviceId}/agents?refresh=1`);
  };
  return { server, dispatcher, project, learns };
}
type World = Awaited<ReturnType<typeof setup>>;

async function start({ server }: World, issueId: string) {
  const { body } = await startedBy(server, server.api.post(`/api/issues/${issueId}/start`));
  expect(body.startError).toBeNull();
  return body.issue.run.session;
}
/** A planning session with a plan that waits, made without choosing a model unless `input` does. */
async function planned({ server, dispatcher, project }: World, input: object = {}) {
  const issue = await startedBy(server, createIssue(server, project.id, { planMode: true, start: true, ...input }));
  emitPlan(dispatcher, issue.run.session.id);
  await dispatcher.waitForAck(issue.run.session.id, 2);
  return { issue, path: await planVersionPath(server, issue.id) };
}
async function execute({ server }: World, path: string, input: object = {}) {
  const { body } = await startedBy(
    server,
    server.api.post(`${path}/execute`, { acknowledgeMainBusy: true, ...input }),
  );
  expect(body.startError).toBeNull();
  return body.issue.run.session;
}

describe('没有自己选过模型：用设备上最新的 Opus', () => {
  it('新建、启动、执行 plan 都落在版本最高的那个；Issue 上存的仍是 opus', async () => {
    const world = await setup(V56);
    const { issue, path } = await planned(world);
    expect(issue.run.model).toBe('opus');
    expect(issue.run.session).toMatchObject({ agent: 'claude', model: 'claude-opus-5-6' });
    expect(await execute(world, path)).toMatchObject({ agent: 'claude', model: 'claude-opus-5-6', effort: 'xhigh' });
    expect(world.dispatcher.commandsNamed('session.start').at(-1)?.payload).toMatchObject({ model: 'claude-opus-5-6' });
  });

  it('Server 不重启，目录里多出新版本之后再执行，就用新版本', async () => {
    const world = await setup(V56);
    const first = await planned(world);
    const second = await planned(world);
    expect((await execute(world, first.path)).model).toBe('claude-opus-5-6');
    await world.learns(V57);
    expect(await execute(world, second.path)).toMatchObject({ model: 'claude-opus-5-7', effort: 'xhigh' });
  });

  it('草稿存着「跟随」，目录更新后再启动用新版本；上次的选择仍是「跟随」', async () => {
    const world = await setup(V56);
    const follow = { agent: 'claude', model: 'opus', effort: 'xhigh' } as const;
    const draft = await createIssue(world.server, world.project.id, follow);
    await world.learns(V57);
    expect(await start(world, draft.id)).toMatchObject({ model: 'claude-opus-5-7', effort: 'xhigh' });
    expect((await world.server.api.get('/api/issue-choices')).body.choices).toMatchObject(follow);
  });

  it('模型没有 xhigh：取它最高的一档；自己选的 effort 不支持，照旧报错', async () => {
    const world = await setup([opus('5-6', ['low', 'medium', 'high'])]);
    const path = `/api/projects/${world.project.id}/issues`;
    const body = {
      title: 'Follow',
      description: 'Work',
      workspace: 'main',
      agent: 'claude',
      model: 'opus',
      start: true,
    };
    const adapted = await startedBy(world.server, world.server.api.post(path, { ...body, effort: 'xhigh' }));
    expect(adapted.body.issue.run.session).toMatchObject({ model: 'claude-opus-5-6', effort: 'high' });
    const refused = await world.server.api.post(path, { ...body, effort: 'max' });
    expect(refused.body.startError).toMatchObject({ code: 'effort_unsupported' });
    expect(refused.body.startError.message).toContain('claude-opus-5-6');
  });

  it('API Key 按它自己的目录找，不看订阅的', async () => {
    const world = await setup(V56, { claudeApiLoopback: true });
    offers(world.dispatcher, V56, V55);
    await world.server.api.put('/api/claude-api-credentials', { apiKey: 'synthetic-default-model-key' });
    const draft = { agent: 'claude', model: 'opus', effort: 'xhigh', planMode: true } as const;
    const api = await createIssue(world.server, world.project.id, { ...draft, provider: 'api' });
    expect(await start(world, api.id)).toMatchObject({ provider: 'api', model: 'claude-opus-5-5' });
    const subscription = await createIssue(world.server, world.project.id, draft);
    expect(await start(world, subscription.id)).toMatchObject({ provider: 'subscription', model: 'claude-opus-5-6' });
    const { agents } = (await world.server.api.get(`/api/devices/${world.project.deviceId}/agents`)).body;
    expect((agents as AgentEntry[]).map(({ agent, provider, latest }) => [agent, provider, latest?.opus])).toEqual(
      expect.arrayContaining([
        ['claude', 'subscription', 'claude-opus-5-6'],
        ['claude', 'api', 'claude-opus-5-5'],
      ]),
    );
  });
});

describe('选了具体版本：目录更新前后都是它', () => {
  const FIXED = { agent: 'claude', model: 'claude-opus-5-5', effort: 'high' } as const;

  it('Issue 上选的、提示词页执行的默认', async () => {
    const world = await setup(V55);
    const chosen = await planned(world, {
      ...FIXED,
      executeAgent: 'claude',
      executeModel: FIXED.model,
      executeEffort: 'low',
    });
    const saved = await planned(world, FIXED);
    await world.server.api.put('/api/follow-up-agent-settings', { kind: 'execute', selection: FIXED });
    await world.learns(V57);
    expect(await execute(world, chosen.path)).toMatchObject({ model: 'claude-opus-5-5', effort: 'low' });
    expect(await execute(world, saved.path)).toMatchObject(FIXED);
    const later = await createIssue(world.server, world.project.id, { ...FIXED, planMode: true });
    expect(await start(world, later.id)).toMatchObject(FIXED);
  });

  it('写了版本而设备上没有：照旧报模型不可用，不换成别的版本', async () => {
    const { server, project } = await setup(V56);
    const issue = await createIssue(server, project.id, { ...FIXED, model: 'claude-opus-5' });
    const { body } = await server.api.post(`/api/issues/${issue.id}/start`);
    expect(body.startError).toMatchObject({ code: 'model_unavailable', message: '模型不可用：claude-opus-5' });
  });

  it('已经开出的会话：重试、恢复都沿用它开时的版本', async () => {
    const world = await setup(V55);
    const { server, dispatcher, project } = world;
    const issue = await startedBy(
      server,
      createIssue(server, project.id, { model: 'opus', effort: 'xhigh', start: true }),
    );
    const { id } = issue.run.session;
    expect(issue.run.session).toMatchObject({ model: 'claude-opus-5-5' });
    await world.learns(V57);
    const failed = dispatcher.emit('event.session.ended.failed', { sessionId: id });
    await dispatcher.waitForAck(id, failed.seq);
    expect(await start(world, issue.id)).toMatchObject({ id, model: 'claude-opus-5-5', effort: 'xhigh' });
    const stopped = dispatcher.emit('event.session.ended.stopped', { sessionId: id });
    await dispatcher.waitForAck(id, stopped.seq);
    await startedBy(server, server.api.post(`/api/sessions/${id}/resume`, {}));
    expect(dispatcher.commandsNamed('session.start').at(-1)?.payload).toMatchObject({
      sessionId: id,
      model: 'claude-opus-5-5',
      effort: 'xhigh',
    });
  });
});

describe('Reporter：没有自己选过，用设备上最新的 Sonnet', () => {
  it('没设过、目录更新后跟着换；选了具体的就是它；存回 sonnet 又跟随', async () => {
    const b = await reportingBench(
      {},
      { prepare: (dispatcher) => dispatcher.replyWith('repo.status', 'result.repo.status') },
    );
    b.server.runtime.db.delete(sideAgentSettings).run();
    const learns = async (models: Models) => {
      offers(b.dispatcher, models);
      await b.server.api.get(`/api/devices/${b.project.deviceId}/agents?refresh=1`);
    };
    const chooses = (model: string) =>
      b.server.api.put('/api/side-agent-settings', { agent: 'claude', model, effort: null });
    /** The model the Reporter of the session's next turn is started on. */
    const reportsOn = async (turn: number) => {
      await turnReported(b, b.sessionId, { development: 'unfinished' }, turn);
      return reporterStarts(b.dispatcher)[turn]!.payload.model;
    };
    await learns(V55);
    expect(await reportsOn(0)).toBe('claude-sonnet-5-5');
    await learns(V56);
    expect(await reportsOn(1)).toBe('claude-sonnet-5-6');
    await chooses('claude-sonnet-5-5');
    expect(await reportsOn(2)).toBe('claude-sonnet-5-5');
    await chooses('sonnet');
    expect(await reportsOn(3)).toBe('claude-sonnet-5-6');
  });
});

describe('接力的验证：开工前的检查被拒绝时，会话照样开', () => {
  /** The verification the main session's report asks for, once the device refuses to be asked. */
  async function verified(b: Bench) {
    const { issueId, sessionId } = await startedIssue(b);
    const { db } = b.s.runtime;
    db.update(issueRuns)
      .set({ verificationMode: 'auto', autoReview: false })
      .where(eq(issueRuns.issueId, issueId))
      .run();
    const ended = b.dispatcher.emit('event.session.message.result', { sessionId });
    await b.dispatcher.waitForAck(sessionId, ended.seq);
    await waitFor(() => !factsNow(b, sessionId).turnActive, 'the turn ended');
    const turn = factsNow(b, sessionId).turnCount;
    db.update(sessions).set({ turnCount: turn }).where(eq(sessions.id, sessionId)).run();
    const { report } = appliedReport(b.s, sessionId, {
      development: 'done',
      verification: 'none',
      conclusion: '做完了',
    });
    db.update(sessions).set({ reportStatus: 'reported', reportTurn: turn }).where(eq(sessions.id, sessionId)).run();
    db.update(sessionReports)
      .set({ status: 'applied', followUp: 'verification', followUpAt: null, turn })
      .where(eq(sessionReports.id, report.id))
      .run();
    const error = { code: 'privacy_pending', message: 'macOS is waiting for permission' } as const;
    b.dispatcher.on('agent.inspect', ({ name }) => ({ kind: 'result', name, ok: false, error }));
    await b.s.api.get(`/api/devices/${b.dispatcher.machine!.id}/agents?refresh=1`);
    void b.s.runtime.issueSessions.startFollowUp(sessionId, 'verification', report.id as string);
    const opened = and(eq(sessions.issueId, issueId), eq(sessions.source, 'verification'));
    return waitFor(() => db.select().from(sessions).where(opened).get(), 'the verification');
  }

  it('用最后一次读到的目录换名字', async () => {
    const b = await bench();
    offers(b.dispatcher, V56);
    expect(await verified(b)).toMatchObject({ agent: 'claude', model: 'claude-opus-5-6', effort: 'xhigh' });
  });

  it('一次目录都没读到过：原样交给 claude，它自己认得 opus', () => {
    const none = { agentCatalog: () => ({}) } as unknown as AgentDirectory;
    expect(lastKnownSelection(none, 'd', 'u', BUILT_IN_EXECUTION)).toEqual(BUILT_IN_EXECUTION);
    const loggedOut = { agentCatalog: () => ({ claude: false }) } as unknown as AgentDirectory;
    expect(lastKnownSelection(loggedOut, 'd', 'u', BUILT_IN_EXECUTION)).toEqual(BUILT_IN_EXECUTION);
  });
});

describe('模型目录写明不带版本号的名字指向谁 latest', () => {
  async function entries(server: TestServer, deviceId: string) {
    return (await server.api.get(`/api/devices/${deviceId}/agents`)).body.agents as AgentEntry[];
  }

  it('Claude 带 opus 和 sonnet，目录变了跟着变；别的 Agent 不带', async () => {
    const world = await setup(V56);
    const of = async (agent: string) =>
      (await entries(world.server, world.project.deviceId)).find((entry) => entry.agent === agent)!;
    expect((await of('claude')).latest).toEqual({ opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6' });
    expect(await of('codex')).not.toHaveProperty('latest');
    await world.learns(V57);
    expect((await of('claude')).latest).toEqual({ opus: 'claude-opus-5-7', sonnet: 'claude-sonnet-5-6' });
  });

  it('还没有目录、目录里没有这个名字：不带', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    const project = await createProject(server);
    dispatcher.on('agent.inspect', ({ name }) => ({
      kind: 'result',
      name,
      ok: false,
      error: { code: 'internal_error', message: 'no answer' },
    }));
    expect((await entries(server, project.deviceId))[0]).not.toHaveProperty('latest');
    offers(dispatcher, [opus('5-6')]);
    await server.api.get(`/api/devices/${project.deviceId}/agents?refresh=1`);
    expect((await entries(server, project.deviceId))[0]!.latest).toEqual({ opus: 'claude-opus-5-6' });
  });
});

it.each([
  { efforts: ['low', 'high', 'xhigh', 'max'], expected: 'xhigh' },
  { efforts: ['low', 'medium', 'high'], expected: 'high' },
  { efforts: [], expected: null },
])(
  '内置默认的 effort 按目录调整 $efforts -> $expected，写了版本或别的 effort 的不调整',
  async ({ efforts, expected }: { efforts: string[]; expected: string | null }) => {
    const entry = {
      agent: 'claude',
      capabilities: { planMode: true },
      stale: false,
      inspection: { installed: true, authenticated: true, models: [opus('5-5', efforts), opus('5-6', efforts)] },
    };
    const directory = {
      list: async () => ({ agents: [entry] }),
      mayHaveMore: () => false,
    } as unknown as AgentDirectory;
    const resolve = (selection: object) =>
      resolveSelection(directory, 'd', 'p', { ...BUILT_IN_EXECUTION, ...selection }, false);
    expect(await resolve({})).toEqual({ selection: { agent: 'claude', model: 'claude-opus-5-6', effort: expected } });
    // By value, not by which object it is: a draft that follows holds the same three.
    expect(await resolve({ provider: 'subscription' })).toMatchObject({ selection: { effort: expected } });
    if (!efforts.includes('xhigh')) {
      expect((await resolve({ model: 'claude-opus-5-6' })).error?.code).toBe('effort_unsupported');
      expect((await resolve({ effort: 'max' })).error?.code).toBe('effort_unsupported');
    }
  },
);
