import { describe, expect, it } from '@vibench/test-kit';
import { claudeAdapter } from '../src/agents/claude/adapter.ts';
import { livePlanQuestion } from './support/questions.ts';

describe('Claude adapter fixtures', () => {
  it('normalizes native questions with stable ids, and accepts ids without rewriting user input', () => {
    const { input } = livePlanQuestion();
    const body = claudeAdapter.readRequest('AskUserQuestion', input);
    expect(body.kind).toBe('question');
    if (body.kind !== 'question' || !body.questions) throw new Error('expected questions');
    expect(body.questions.map((q) => q.id)).toEqual(['0', '1', '2', '3']);
    const request = {
      kind: 'request' as const,
      requestId: 'req',
      toolName: 'AskUserQuestion',
      input,
      state: 'pending' as const,
      request: body,
    };
    const result = claudeAdapter.answerQuestion(request, {
      answers: [{ question: '0', labels: [], custom: '  原样\n' }],
    });
    expect(result).toEqual({
      type: 'respond',
      response: {
        behavior: 'allow',
        updatedInput: { ...input, answers: { [body.questions[0]!.question]: '  原样\n' } },
      },
    });
  });
  it('reports turn activity and observed model without changing the snapshot', () => {
    const view = claudeAdapter.deriveView(
      {
        kind: 'event',
        sessionId: 's',
        seq: 1,
        ts: '2026-10-09T00:00:00.000Z',
        name: 'session.message',
        payload: { message: { type: 'system', subtype: 'init', model: 'observed' } },
      },
      { resumed: false, interruptPending: false, agentSessionId: 'native' },
    );
    expect(view.observedModel).toBe('observed');
  });
});

it.each([
  { question: '', options: [{ label: 'a' }] },
  { question: 'q', options: [] },
  { question: 'q', options: [{ label: 'a' }, { label: 'a' }] },
  { question: 'q', options: [{ label: 'a', description: 42 }] },
  { question: 'q', header: 42, options: [{ label: 'a' }] },
  { question: 'q', multiSelect: 'yes', options: [{ label: 'a' }] },
])('retains the previous UI read-only fallback for malformed native questions: %j', (question) => {
  expect(claudeAdapter.readRequest('AskUserQuestion', { questions: [question] })).toMatchObject({
    kind: 'question',
    questions: undefined,
  });
});

it.each([
  {
    name: 'allowed uses the selected window',
    info: {
      status: 'allowed',
      rateLimitType: 'five_hour',
      unifiedWindows: { five_hour: { utilization: 0.01 }, seven_day: { utilization: 0.03 } },
    },
    expected: 0.01,
  },
  {
    name: 'allowed_warning prefers the top-level number',
    info: {
      status: 'allowed_warning',
      rateLimitType: 'five_hour',
      utilization: 0.98,
      unifiedWindows: { five_hour: { utilization: 0.9 } },
    },
    expected: 0.98,
  },
  {
    name: 'rejected uses the selected window',
    info: { status: 'rejected', rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 1 } } },
    expected: 1,
  },
  {
    name: 'top-level zero takes precedence',
    info: { utilization: 0, rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 1 } } },
    expected: 0,
  },
  {
    name: 'non-numeric top-level falls back',
    info: { utilization: '0.9', rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: 0.03 } } },
    expected: 0.03,
  },
  {
    name: 'missing selected window',
    info: { rateLimitType: 'seven_day', unifiedWindows: { five_hour: { utilization: 1 } } },
    expected: null,
  },
  { name: 'missing window type', info: { unifiedWindows: { five_hour: { utilization: 1 } } }, expected: null },
  {
    name: 'missing utilization',
    info: { rateLimitType: 'five_hour', unifiedWindows: { five_hour: {} } },
    expected: null,
  },
  {
    name: 'non-numeric utilization',
    info: { utilization: '1', rateLimitType: 'five_hour', unifiedWindows: { five_hour: { utilization: '1' } } },
    expected: null,
  },
  { name: 'null window container', info: { rateLimitType: 'five_hour', unifiedWindows: null }, expected: null },
])('reads rate-limit utilization: $name', ({ info, expected }) => {
  const view = claudeAdapter.deriveView(
    {
      kind: 'event',
      sessionId: 's',
      seq: 1,
      ts: '2026-10-21T02:16:36.738Z',
      name: 'session.message',
      payload: { message: { type: 'rate_limit_event', rate_limit_info: info } },
    },
    { resumed: false, interruptPending: false },
  );
  expect(view.rateLimit?.utilization).toBe(expected);
});

it('parses rate-limit observations without timeline items and excludes the synthetic quota reply from activity', async () => {
  const { default: fixture } = await import('./fixtures/usage-limit-hit.json');
  const derive = (message: Record<string, unknown>) =>
    claudeAdapter.deriveView(
      {
        kind: 'event',
        sessionId: 's',
        seq: 1,
        ts: '2026-10-20T08:54:00.000Z',
        name: 'session.message',
        payload: { message },
      },
      { resumed: false, interruptPending: false },
    );
  expect(derive(fixture['85'])).toMatchObject({
    items: [],
    rateLimit: {
      status: 'rejected',
      resetsAt: new Date(fixture['85'].rate_limit_info.resetsAt * 1000).toISOString(),
      window: 'five_hour',
      utilization: null,
      at: '2026-10-20T08:54:00.000Z',
    },
  });
  expect(derive(fixture['94']).turnActive).toBeUndefined();
  expect(derive(fixture['95']).items[0]?.data).toMatchObject({
    kind: 'turn_end',
    outcome: 'usage_limit',
    errorText: fixture['95'].result,
  });
  expect(
    derive({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', utilization: 0.98 } }).rateLimit,
  ).toMatchObject({ status: 'allowed_warning', utilization: 0.98, resetsAt: null, window: null });
  expect(derive({ ...fixture['95'], api_error: 'other_error' }).items[0]?.data).toMatchObject({ outcome: 'error' });
});

it('Claude 非原生 plan 发回普通审阅消息，不走原生 deny，也不加断开引语', () => {
  for (const detached of [false, true]) {
    expect(claudeAdapter.revisePlan({ kind: 'request', requestId: 'plan_report_1', toolName: 'Plan', input: {}, state: 'pending', ...(detached ? { detached: true as const } : {}),
      request: { kind: 'plan', native: false, via: 'reporter', plan: { plan: '# Plan' } } }, { annotations: [], comment: '  请改\n' }))
      .toEqual({ type: 'message', origin: 'plan_review', text: '  请改\n' });
  }
});
