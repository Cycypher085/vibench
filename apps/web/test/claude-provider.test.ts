import { describe, expect, it } from 'vitest';
import type { AgentPreset, AgentSelection, FollowUpAgentSettings } from '../src/lib/api/types.ts';
import { defaultExecution, presetOf, resolvedSelection, selectionText } from '../src/lib/agent-picker.ts';
import { SIGNAL_BOX_AGENTS, startFault } from '../src/lib/device-error.ts';
import { followUpForm, followUpRequestBody } from '../src/lib/follow-ups.ts';
import { seedDraft } from '../src/lib/form-dock.ts';
import { keptNewSession, newSessionHandover, newSessionRequest, type NewSessionForm } from '../src/lib/new-session.ts';
import { selectionIssue, selectionProblem } from '../src/lib/selection-problem.ts';
import { sideAgentEdited, sideAgentRequest } from '../src/lib/side-agent.ts';
import { FakeServer } from '../src/storybook/fake-server.ts';
import { agentDirectory, DEVICE_ID, issue, session, world } from '../src/storybook/fixtures.ts';
import { ApiError } from '../src/lib/api/client.ts';
import { isDeliveryUnknown, submitFailure } from '../src/lib/delivery.ts';
import { errorWords as coordinatorErrorWords } from '../src/lib/coordinator-error.ts';
import { stopWords } from '../src/lib/coordinator-thread.ts';
import { routerAuthWarning, subscriptionLimit } from '../src/lib/claude-provider.ts';
import { agent, quotaWindow } from '../src/storybook/scenes/devices.ts';

const subscription = { agent: 'claude', provider: 'subscription', model: 'claude-opus-5-5', effort: 'high' } as const;
const apiSelection = { ...subscription, provider: 'api' } as const;
const defaults: FollowUpAgentSettings = { execute: null, review: null, verification: null, merge: null };

describe('Router 的认证告警', () => {
  it('选了订阅却用了环境变量里的 Key 时提醒可能按 API 计费', () => {
    expect(routerAuthWarning('subscription', 'ANTHROPIC_API_KEY')).toEqual({
      title: 'Coordinator 没有用 Claude 订阅',
      detail: '实际用的是环境变量中的 API Key，可能按 API 计费',
    });
  });

  it('选了 API 时说明实际来源，none 不猜测登录方式', () => {
    expect(routerAuthWarning('api', 'oauth')).toEqual({
      title: 'Coordinator 没有用你配置的 API Key',
      detail: '实际用的是 Claude OAuth',
    });
    expect(routerAuthWarning('api', 'none').detail).toBe('Claude 没有报告用了哪个 API Key');
  });
});

describe('Claude Provider 的选择与回读', () => {
  it('最近的 API 预设在目录加载前后沿用，仍可沿用明确的订阅选择', () => {
    const presets = {
      presets: [{ ...apiSelection, id: 'api-recent', modelName: 'Opus', usedAt: '2026-12-04T07:00:00.000Z' }],
      lastUsedId: 'api-recent',
    };
    const entries = agentDirectory();
    const unavailable = [
      ...entries,
      { ...entries[0]!, provider: 'api' as const, inspection: null, checkedAt: null, stale: true },
    ];
    expect(defaultExecution(presets, undefined)).toEqual(apiSelection);
    expect(defaultExecution(presets, unavailable)).toEqual(apiSelection);
    expect(defaultExecution(presets, entries)).toEqual(apiSelection);
    expect(defaultExecution(presets, unavailable, { ...subscription, model: 'retired' })).toEqual(apiSelection);
    expect(defaultExecution(presets, unavailable, subscription)).toEqual(subscription);
  });

  it('从既有 Issue 种出的接力草稿只写回原来指定的字段', () => {
    const form = seedDraft(
      issue({
        run: {
          reviewAgent: null,
          reviewModel: 'claude-sonnet-5-5',
          reviewEffort: null,
          reviewProvider: null,
          verificationAgent: null,
          verificationModel: null,
          verificationEffort: 'high',
          verificationProvider: null,
          mergeAgent: null,
          mergeModel: null,
          mergeEffort: null,
          mergeProvider: 'api',
        },
      }),
    ).followUps;
    expect(followUpRequestBody(form, agentDirectory())).toMatchObject({
      reviewAgent: null,
      reviewModel: 'claude-sonnet-5-5',
      reviewEffort: null,
      reviewProvider: null,
      verificationAgent: null,
      verificationModel: null,
      verificationEffort: 'high',
      verificationProvider: null,
      mergeAgent: null,
      mergeModel: null,
      mergeEffort: null,
      mergeProvider: 'api',
    });
  });

  it('同一模型的两个 Provider 匹配不同预设，旧预设按订阅匹配', () => {
    const saved = {
      id: 'sub',
      agent: subscription.agent,
      model: subscription.model,
      effort: 'high',
      modelName: 'Opus',
      usedAt: null,
    } satisfies AgentPreset;
    const apiPreset = { ...saved, id: 'api', provider: 'api' } satisfies AgentPreset;
    const presets = [saved, apiPreset];
    expect(presetOf(presets, subscription, agentDirectory())).toBe(saved);
    expect(presetOf(presets, apiSelection, agentDirectory())).toBe(apiPreset);
    expect(selectionText(apiSelection, agentDirectory())).toContain('Claude API');
  });

  it('缺 API Key：默认说到 Agents 页，新版传了位置就说 Signal Box 的 Agents 页', () => {
    const [local] = agentDirectory();
    const error = { code: 'claude_api_key_missing', message: '请先配置 Claude API Key' };
    const refused = [{ ...local!, provider: 'api' as const, inspection: null, stale: true, error }];
    const agentsPage = SIGNAL_BOX_AGENTS;
    expect(selectionProblem([local!], apiSelection)).toBe('Claude API 需要可用的 API Key。请到 Agents 页配置。');
    expect(selectionProblem([local!], apiSelection, { agentsPage })).toBe(
      'Claude API 需要可用的 API Key。请到 Signal Box 的 Agents 页配置。',
    );
    expect(selectionIssue(refused, apiSelection)?.hint).toMatch(/^请到 Agents 页配置后再试。/);
    expect(selectionIssue(refused, apiSelection, { agentsPage })?.hint).toMatch(/^请到 Signal Box 的 Agents 页配置后再试。/);
  });

  it('API 选择读取自己的设备目录，即使订阅没有登录', () => {
    const [local] = agentDirectory();
    const inspection = local!.inspection!;
    const entries = [
      { ...local!, inspection: { ...inspection, authenticated: false } },
      {
        ...local!,
        provider: 'api' as const,
        inspection: {
          ...inspection,
          models: inspection.models.map((model) => ({ ...model, defaultEffort: 'low' })),
        },
      },
    ];
    expect(selectionProblem(entries, subscription)).toContain('登录');
    expect(selectionProblem(entries, apiSelection)).toBeUndefined();
    expect(resolvedSelection(entries, { ...apiSelection, effort: null })).toMatchObject({
      effort: 'low',
      provider: 'api',
    });
  });

  it('四组后续会话的 Provider 各自从 Issue 回读并写回', () => {
    const base = { ...defaults, execute: subscription };
    const form = followUpForm(
      issue({
        run: {
          executeAgent: null,
          executeModel: null,
          executeEffort: null,
          executeProvider: 'api',
          reviewProvider: 'subscription',
          verificationProvider: 'api',
          mergeProvider: 'subscription',
        },
      }).run,
      base,
    );
    expect(form.execute.own?.provider).toBe('api');
    expect(followUpRequestBody(form)).toMatchObject({
      executeProvider: 'api',
      reviewProvider: 'subscription',
      verificationProvider: 'api',
      mergeProvider: 'subscription',
    });
  });

  it('新建会话刷新交接后仍提交所选 Provider', () => {
    const form: NewSessionForm = { name: '', goal: '', prompt: '继续', tags: [] };
    const handover = newSessionHandover(form, { planMode: false, base: undefined, selection: apiSelection });
    const restored = keptNewSession(handover);
    expect(restored?.selection).toEqual(apiSelection);
    expect(newSessionRequest(restored!.form, restored!.selection!, false, false)).toMatchObject({ provider: 'api' });
  });

  it('Side 仅改变 Provider 也能保存', () => {
    const saved = { ...subscription, effort: 'high', updatedAt: null } as const;
    expect(sideAgentEdited(saved, apiSelection)).toBe(true);
    expect(sideAgentRequest(apiSelection)).toMatchObject({ provider: 'api' });
  });
});

describe('FakeServer 的 Provider 契约', () => {
  it('API 目录缺 Key 时没有 inspection，配置后恢复', async () => {
    const { api } = new FakeServer(world());
    const read = async () => (await api.listAgents(DEVICE_ID, undefined)).find((entry) => entry.provider === 'api');
    expect(await read()).toMatchObject({
      inspection: null,
      checkedAt: null,
      stale: true,
      error: { code: 'claude_api_key_missing' },
    });
    await api.saveClaudeApiCredentials({ apiKey: 'sample-credential-1234' });
    expect(await read()).toMatchObject({ inspection: { authenticated: true } });
  });

  it('账号执行默认是 Codex 时，拒绝给隐式执行 Agent 传入 Claude Provider', async () => {
    const draft = issue({ run: { status: 'draft', executeAgent: null, executeModel: null, executeEffort: null } });
    const execute: AgentSelection = { agent: 'codex', model: 'gpt-6.1-sol', effort: 'high' };
    const { api } = new FakeServer(world({ issues: [draft], followUpAgentSettings: { ...defaults, execute } }));
    await expect(
      api.updateIssue(draft.id, { expectedRevision: draft.revision, executeProvider: 'api' }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'invalid_request',
    });
  });

  it('保存同模型的两种预设后，重读仍是两条', async () => {
    const { api } = new FakeServer(world({ agentPresets: [] }));
    await api.saveAgentPreset({ ...subscription, modelName: 'Opus' });
    await api.saveAgentPreset({ ...apiSelection, modelName: 'Opus' });
    expect((await api.listAgentPresets()).presets.map((preset) => preset.provider)).toEqual(['api', 'subscription']);
  });

  it('API 恢复按会话快照，清除 Key 或连接未保护时拒绝发送', async () => {
    const main = session({ provider: 'api', status: 'ended', canResume: true, deviceId: DEVICE_ID });
    const server = new FakeServer(
      world({
        issues: [issue({ run: { provider: 'subscription', session: main, sessions: [main] } })],
        claudeApiUnprotectedDevices: [DEVICE_ID],
      }),
    );
    expect((await server.api.resumeSession(main.id, '继续')).startError?.code).toBe('claude_api_key_missing');
    await server.api.saveClaudeApiCredentials({ apiKey: 'sample-credential-1234' });
    expect((await server.api.resumeSession(main.id, '继续')).startError?.code).toBe('claude_api_transport_unprotected');
    expect((await server.api.getSession(main.id)).provider).toBe('api');
    expect(server.received).toEqual([]);
  });

  it('托管入口保护保存、清除和候选测试，测试已存 Key 后清除余额标记', async () => {
    const held = {
      configured: true,
      keyPreview: 'example…1234',
      unreadable: false,
      updatedAt: '2026-12-04T01:00:00.000Z',
      balanceLowAt: '2026-12-04T02:00:00.000Z',
    };
    const { api } = new FakeServer(
      world({
        authMethods: {
          ingress: 'tunnel',
          password: false,
          passkey: true,
          webOrigin: 'https://app.vibench.dev',
          accountMissing: false,
        },
        loginPasskeyId: 'test-passkey',
        verifiedAt: '2000-01-01T00:00:00.000Z',
        claudeApiCredentials: held,
      }),
    );
    const candidate = { apiKey: 'sample-credential-5678' };
    for (const call of [
      () => api.saveClaudeApiCredentials(candidate),
      () => api.clearClaudeApiCredentials(),
      () => api.testClaudeApiCredentials(candidate),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 403, code: 'passkey_verification_required' });
    }
    expect(await api.getClaudeApiCredentials()).toEqual(held);
    expect(await api.testClaudeApiCredentials()).toEqual({ ok: true });
    expect(await api.getClaudeApiCredentials()).toEqual({ ...held, balanceLowAt: null });
  });
});

it('缺 Key 和子设备链路未保护有各自的启动提示', () => {
  const key = startFault({ code: 'claude_api_key_missing', message: 'missing' }, 'Atlas', '启动');
  const link = startFault({ code: 'claude_api_transport_unprotected', message: 'unprotected' }, 'Atlas', '启动');
  expect(key.reason).toContain('API Key');
  expect(link.reason).toContain('连接');
  expect(key.note).toContain('请到 Agents 页配置');
  for (const words of [
    coordinatorErrorWords(new ApiError(409, 'claude_api_key_missing', 'missing')),
    stopWords({ code: 'start_failed', error: 'missing', errorCode: 'claude_api_key_missing' }),
  ])
    expect(words).toContain('请到 Signal Box 的 Agents 页配置');
  expect(link.note).toContain('TLS');
  const refused = new ApiError(409, 'claude_api_transport_unprotected', 'unprotected');
  expect(isDeliveryUnknown(refused)).toBe(false);
  expect(submitFailure(refused, '失败')).toMatchObject({ title: '没有发出去', reason: expect.stringContaining('TLS') });
});

it('订阅上限只在最近已知额度仍未重置时显示', () => {
  const start = '2026-12-04T01:00:00.000Z';
  const reset = '2026-12-04T02:00:00.000Z';
  const claude = agent('claude', {
    quota: { offline: false, windows: [quotaWindow({ exhausted: true, resetsAt: reset })] },
  });
  expect(subscriptionLimit(claude, Date.parse(start))).toMatch(/^已达上限 · .* 重置$/);
  expect(subscriptionLimit(claude, Date.parse(reset))).toBeNull();
});
