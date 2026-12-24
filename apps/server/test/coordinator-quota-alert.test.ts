import { crdCoordinators } from '@vibench/coordinator';
import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { agentQuota, deviceAgents } from '../src/db/schema.ts';
import { coordinatorProject, deviceId } from './support/coordinator.ts';
import { fullOverview } from './support/overview.ts';
import { executedDuring } from './support/statements.ts';

// 额度提醒在 Server 这一侧（kb/plans/2026-12-23-quota-alert.md）：额度从哪几行读，PATCH 的两种正文，首页和工作页带出的
// 开关。什么时候提醒在 Coordinator 包里测。

const root = '/api/coordinators';
const HOUR = 3_600_000;
const rule = { agent: 'claude' as const, below: 5, instructions: '不再用 Opus 开新的 Worker。\n' };

async function setup(quotaAlerts = [rule]) {
  const { server, project, host, user, coordinators, dispatcher } = await coordinatorProject();
  server.clock.freeze();
  const { db } = server.runtime;
  const id = await host.create(project.id, user);
  const { preference } = coordinators.get(id)!;
  const setPreference = (value: typeof preference) =>
    db.update(crdCoordinators).set({ preference: value }).where(eq(crdCoordinators.id, id)).run();
  setPreference({ ...preference!, quotaAlerts });
  const now = () => server.clock.now().getTime();
  const account = (label: string) =>
    db
      .insert(deviceAgents)
      .values({
        ...{ deviceId, agent: 'claude', installed: true, authenticated: true, account: { label } },
        checkedAt: server.clock.now().toISOString(),
      })
      .onConflictDoUpdate({ target: [deviceAgents.deviceId, deviceAgents.agent], set: { account: { label } } })
      .run();
  let seq = 0;
  const used = (usedPercent: number, more: Partial<typeof agentQuota.$inferInsert> = {}) =>
    db
      .insert(agentQuota)
      .values({
        ...{ deviceId, agent: 'claude', account: 'me@example.test', window: 'seven_day', usedPercent },
        ...{ resetsAt: new Date(now() + 48 * HOUR).toISOString(), observedAt: new Date(now()).toISOString() },
        seq: ++seq,
        ...more,
      })
      .run();
  account('me@example.test');
  const tick = (ms = 60_000) => {
    server.clock.advance(ms);
    coordinators.tick(server.clock.now());
  };
  const events = () =>
    coordinators
      .thread(id, { limit: 1_000 })
      .flatMap(({ content }) => (String(content.event).startsWith('quota_') ? [content] : []));
  const path = `${root}/${id}`;
  const row = async () =>
    (await server.api.get('/api/deck/coordinators')).body.rows.find((each: { id: string }) => each.id === id);
  return {
    server,
    api: server.api,
    coordinators,
    dispatcher,
    id,
    path,
    account,
    used,
    tick,
    events,
    row,
    setPreference,
  };
}

it('按当前账号的额度提醒，别的账号和重置过的不算', async () => {
  const t = await setup();
  t.used(99, { account: 'other@example.test' });
  t.used(99, { window: 'seven_day_opus', resetsAt: t.server.clock.now().toISOString() });
  t.used(94);
  t.tick();
  expect(t.events()).toEqual([]);

  t.account('other@example.test');
  t.tick();
  expect(t.events()).toEqual([
    {
      ...{ event: 'quota_alert', agent: 'claude', window: 'seven_day', left: 1, below: 5 },
      ...{ resetsAt: expect.any(String), instructions: rule.instructions },
    },
  ]);
  const { body } = await t.api.get(`${t.path}/thread`);
  expect(body.entries.at(-1)).toMatchObject({
    ...{ kind: 'system.event', from: 'system', to: null, expects: 'info' },
    content: { event: 'quota_alert', instructions: rule.instructions },
  });
});

it('没有登录信息时用没写账号的那几行，被拒绝的算用完了', async () => {
  const t = await setup([{ ...rule, agent: 'codex' as never }]);
  t.used(3, { agent: 'codex', account: '', window: 'codex:10080', status: 'rejected' });
  t.tick();
  expect(t.events()).toMatchObject([{ event: 'quota_alert', agent: 'codex', window: 'codex:10080', left: 0 }]);
});

it('PATCH 收标题、开关或两个一起，在工作页和首页看得到', async () => {
  const t = await setup();
  const { api, path } = t;
  for (const invalid of [{}, { quotaAlerts: 'off' }, { quotaAlerts: null }, { quotaAlerts: false, other: 1 }])
    expect(await api.patch(path, invalid)).toMatchObject({ status: 400, body: { error: { code: 'invalid_request' } } });
  expect(await fullOverview(api, path)).toMatchObject({
    body: { meta: { features: { quota_alerts: true }, preference: { quotaAlerts: [rule] } } },
  });
  expect(await t.row()).toMatchObject({ quotaAlerts: 'on' });

  expect(await api.patch(path, { quotaAlerts: false })).toMatchObject({
    status: 200,
    body: { rev: expect.any(Number), summary: { id: t.id }, meta: { title: null, features: { quota_alerts: false } } },
  });
  expect(await t.row()).toMatchObject({ quotaAlerts: 'off' });
  // 和现在一样的什么都不记。
  expect(await api.patch(path, { quotaAlerts: false })).toMatchObject({ status: 200 });
  expect(t.events()).toMatchObject([{ event: 'quota_alerts_switched', on: false, by: expect.stringMatching(/^usr_/) }]);

  expect(await api.patch(path, { title: ' \n', quotaAlerts: true })).toMatchObject({ status: 400 });
  expect(await t.row()).toMatchObject({ title: null, quotaAlerts: 'off' });
  expect(await api.patch(path, { title: '新标题', quotaAlerts: true })).toMatchObject({
    status: 200,
    body: { meta: { title: '新标题', features: { quota_alerts: true } } },
  });
  expect(await t.row()).toMatchObject({ title: '新标题', quotaAlerts: 'on' });

  expect(await api.post(`${path}/end`)).toMatchObject({ status: 200 });
  expect(await api.patch(path, { quotaAlerts: false })).toMatchObject({
    status: 409,
    body: { error: { code: 'coordinator_ended' } },
  });
  expect(await t.row()).toMatchObject({ state: 'ended', quotaAlerts: 'on' });
});

it('没有规则、旧的快照和没有快照的，首页都是 null', async () => {
  const t = await setup([]);
  expect(await t.row()).toMatchObject({ quotaAlerts: null });
  const { quotaAlerts: _, ...before } = t.coordinators.get(t.id)!.preference!;
  t.setPreference(before);
  expect(await t.row()).toMatchObject({ quotaAlerts: null });
  t.setPreference(null);
  expect(await t.row()).toMatchObject({ quotaAlerts: null });
});

it('没有规则的 Coordinator 不读额度，有规则的每分钟读一次', async () => {
  const quotaReads = (t: Awaited<ReturnType<typeof setup>>) => {
    t.tick();
    return executedDuring(() => {
      for (let i = 0; i < 12; i++) t.tick(5_000);
    }).sql.filter((sql) => /"agent_quota"|"device_agents"/.test(sql)).length;
  };
  expect(quotaReads(await setup([]))).toBe(0);
  // 三个 Agent 各一次，加上它们的账号。
  expect(quotaReads(await setup())).toBe(4);
});
