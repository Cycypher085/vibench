import type { SessionEvent } from '@vibench/sessions';
import { describe, expect, it } from '@vibench/test-kit';
import { sessionReports, submissions } from '../src/db/schema.ts';
import { latestSubmissionsOf } from '../src/domain/issue-sessions/submissions.ts';
import { toSessionView } from '../src/domain/views.ts';
import { reportFixture, T } from './support/report-fixture.ts';
import { summarizeToolCall } from '@vibench/sessions/claude';
import { deriveView } from '../src/agents/claude/view.ts';
import { loadFixture } from './support/fixtures.ts';

const context = { interruptPending: false, resumed: false };

function messageEvent(message: Record<string, unknown>): SessionEvent {
  const event = loadFixture<SessionEvent>('event.session.message.assistant');
  return { ...event, payload: { message } } as SessionEvent;
}

describe('会话视图：从事件得到可以直接渲染的条目', () => {
  it('Claude 的文字完整保留，工具调用折叠成一行', () => {
    const view = deriveView(loadFixture<SessionEvent>('event.session.message.assistant'), context);

    expect(view.items.map((item) => item.data)).toEqual([
      { kind: 'assistant_text', text: '我先看一下现有的登录代码。' },
      {
        kind: 'tool_call',
        toolUseId: 'toolu_01',
        name: 'Read',
        summary: '/Users/me/Code/demo/src/auth.ts',
        state: 'running',
      },
    ]);
  });

  it('工具调用的完整参数放在详情里，不放在列表条目里', () => {
    const view = deriveView(loadFixture<SessionEvent>('event.session.message.assistant'), context);
    const toolCall = view.items[1];

    expect(toolCall?.detail).toEqual({ input: { file_path: '/Users/me/Code/demo/src/auth.ts' } });
    expect(toolCall?.data).not.toHaveProperty('input');
  });

  it('thinking 不出现在视图里', () => {
    const view = deriveView(
      messageEvent({
        type: 'assistant',
        parent_tool_use_id: null,
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: '用户想要……' },
            { type: 'text', text: '好的。' },
          ],
        },
      }),
      context,
    );

    expect(view.items.map((item) => item.data)).toEqual([{ kind: 'assistant_text', text: '好的。' }]);
  });

  it.each([false, true])('工具结果更新对应的调用（isSynthetic=%s）', (isSynthetic) => {
    const view = deriveView(
      messageEvent({
        type: 'user',
        isSynthetic,
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'export function login() {}' }],
        },
      }),
      context,
    );

    expect(view.items).toEqual([]);
    expect(view.compaction).toBeUndefined();
    expect(view.toolResults).toEqual([
      {
        toolUseId: 'toolu_01',
        state: 'done',
        result: { text: 'export function login() {}', truncated: false },
      },
    ]);
  });

  it('工具结果是多段内容时，文字拼在一起，图片用占位文字代替', () => {
    const view = deriveView(
      messageEvent({
        type: 'user',
        message: {
          role: 'user',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'toolu_01',
              is_error: true,
              content: [
                { type: 'text', text: '第一段' },
                { type: 'image', source: { type: 'base64', data: 'AAAA' } },
                { type: 'text', text: '第二段' },
              ],
            },
          ],
        },
      }),
      context,
    );

    expect(view.toolResults).toEqual([
      { toolUseId: 'toolu_01', state: 'error', result: { text: '第一段\n[image]\n第二段', truncated: false } },
    ]);
  });

  it('过长的工具结果被截断并标记', () => {
    const view = deriveView(
      messageEvent({
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'x'.repeat(100_000) }],
        },
      }),
      context,
    );

    expect(view.toolResults[0]?.result.truncated).toBe(true);
    expect(view.toolResults[0]?.result.text.length).toBe(64 * 1024);
  });

  it('claude 输出里的用户文字不成条，用户消息由 Server 在发送时记录', () => {
    const view = deriveView(
      messageEvent({ type: 'user', message: { role: 'user', content: '给项目加上登录接口' } }),
      context,
    );

    expect(view.items).toEqual([]);
  });

  it('子 agent 内部的消息不出现在视图里', () => {
    const view = deriveView(
      messageEvent({
        type: 'assistant',
        parent_tool_use_id: 'toolu_task',
        message: { role: 'assistant', content: [{ type: 'text', text: '子 agent 的输出' }] },
      }),
      context,
    );

    expect(view.items).toEqual([]);
  });

  it('不认识的消息类型被忽略', () => {
    const view = deriveView(messageEvent({ type: 'future_event', foo: 1 }), context);

    expect(view).toEqual({ items: [], toolResults: [], cancelledRequests: [], detachedRequests: [] });
  });

  it('回合正常结束时，得到一条"回合结束"', () => {
    const view = deriveView(loadFixture<SessionEvent>('event.session.message.result'), context);

    expect(view.items.map((item) => item.data)).toEqual([
      { kind: 'turn_end', outcome: 'completed', subtype: 'success', durationMs: 53211, numTurns: 4 },
    ]);
  });

  it('用户打断后的 error_during_execution 是"已打断"，不是出错', () => {
    const view = deriveView(
      messageEvent({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        num_turns: 1,
        duration_ms: 10,
      }),
      { interruptPending: true, resumed: false },
    );

    expect(view.items[0]?.data).toMatchObject({ kind: 'turn_end', outcome: 'interrupted' });
    expect(view.items[0]?.data).not.toHaveProperty('errorText');
  });

  it('没有打断却收到 error_during_execution 时是出错', () => {
    const view = deriveView(
      messageEvent({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom', 'bang'] }),
      context,
    );

    expect(view.items[0]?.data).toMatchObject({ kind: 'turn_end', outcome: 'error', errorText: 'boom\nbang' });
  });

  it('回合以错误结束时，保留原始错误文本', () => {
    const view = deriveView(
      messageEvent({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'Invalid API key · Please run /login',
      }),
      context,
    );

    expect(view.items[0]?.data).toMatchObject({
      kind: 'turn_end',
      outcome: 'error',
      errorText: 'Invalid API key · Please run /login',
    });
  });

  it('提问请求带着工具的原始输入成为一条"等待回答"', () => {
    const event = loadFixture<SessionEvent>('event.session.request.question');
    const view = deriveView(event, context);

    expect(view.items).toHaveLength(1);
    expect(view.items[0]?.requestId).toBe('req_01');
    expect(view.items[0]?.data).toEqual({
      kind: 'request',
      requestId: 'req_01',
      toolName: 'AskUserQuestion',
      request: { kind: 'question', native: true, questions: expect.any(Array) },
      state: 'pending',
      input: (event.payload as { input: unknown }).input,
    });
  });

  it('请求作废时，更新对应的请求而不是新增一条', () => {
    const view = deriveView(loadFixture<SessionEvent>('event.session.request_cancelled'), context);

    expect(view.items).toEqual([]);
    expect(view.cancelledRequests).toEqual(['req_01']);
  });

  it('会话启动和恢复分别得到不同的条目', () => {
    const event = loadFixture<SessionEvent>('event.session.started');

    expect(deriveView(event, context).items[0]?.data).toEqual({
      kind: 'session_started',
      resumed: false,
      model: 'claude-opus-5-5',
    });
    expect(deriveView(event, { interruptPending: false, resumed: true }).items[0]?.data).toMatchObject({
      kind: 'session_started',
      resumed: true,
    });
  });

  it('会话失败结束时，条目里带原始错误文本', () => {
    const view = deriveView(loadFixture<SessionEvent>('event.session.ended.failed'), context);

    expect(view.items[0]?.data).toEqual({
      kind: 'session_ended',
      reason: 'failed',
      exitCode: 1,
      errorText: 'Invalid API key · Please run /login',
      errorMessage: 'claude exited with code 1',
      errorDetail: 'Invalid API key · Please run /login',
    });
  });

  it('Claude failed 即使 exit 0 也独立保留原因与启动诊断原文', () => {
    const event = loadFixture<SessionEvent>('event.session.ended.failed');
    const message = '  Transport failed\n';
    const detail = '  startup warning\n';
    const view = deriveView({
      ...event,
      payload: { reason: 'failed', exitCode: 0, error: { message, detail } },
    } as SessionEvent, context);

    expect(view.items.map((item) => item.data)).toEqual([{
      kind: 'session_ended', reason: 'failed', exitCode: 0,
      errorText: detail, errorMessage: message, errorDetail: detail,
    }]);
  });

  it.each([
    { message: 'Transport failed' },
    { message: 'Transport failed', detail: 'Transport failed' },
  ])('Claude 失败保留已有诊断，不补造缺失 detail：%j', (error) => {
    const event = loadFixture<SessionEvent>('event.session.ended.failed');
    const data = deriveView({
      ...event, payload: { reason: 'failed', error },
    } as SessionEvent, context).items[0]?.data;

    expect(data).toEqual({
      kind: 'session_ended', reason: 'failed', errorText: error.message,
      errorMessage: error.message,
      ...('detail' in error ? { errorDetail: error.detail } : {}),
    });
  });

  it('Claude 正常结束不生成错误字段', () => {
    const event = loadFixture<SessionEvent>('event.session.ended.stopped');
    expect(deriveView(event, context).items.map((item) => item.data)).toEqual([{
      kind: 'session_ended', reason: 'stopped', exitCode: 0,
    }]);
  });

  it.each(['shutdown', 'lost'] as const)('Claude %s 仍只生成中断条目', (reason) => {
    const event = loadFixture<SessionEvent>('event.session.ended.failed');
    expect(deriveView({
      ...event, payload: { reason, error: { message: 'Transport failed', detail: 'startup warning' } },
    } as SessionEvent, context).items.map((item) => item.data)).toEqual([{ kind: 'session_interrupted' }]);
  });
});

describe('工具调用折叠成一行时显示的关键参数', () => {
  it.each([
    ['Read', { file_path: '/a/b.ts', limit: 10 }, '/a/b.ts'],
    ['Write', { file_path: '/a/b.ts', content: 'x' }, '/a/b.ts'],
    ['Edit', { file_path: '/a/b.ts', old_string: 'x', new_string: 'y' }, '/a/b.ts'],
    ['Bash', { command: 'pnpm test', description: 'Run tests' }, 'pnpm test'],
    ['Grep', { pattern: 'login', path: 'src' }, 'login'],
    ['Glob', { pattern: '**/*.ts' }, '**/*.ts'],
    ['WebFetch', { url: 'https://example.com', prompt: 'x' }, 'https://example.com'],
    ['Task', { description: '探索代码', prompt: '很长的提示词' }, '探索代码'],
  ])('%s', (name, input, summary) => {
    expect(summarizeToolCall(name, input)).toBe(summary);
  });

  it('不认识的工具取第一个文字参数', () => {
    expect(summarizeToolCall('mcp__linear__get_issue', { id: 42, key: 'VIB-1' })).toBe('VIB-1');
  });

  it('没有文字参数时为空', () => {
    expect(summarizeToolCall('TodoRead', {})).toBe('');
  });

  it('多行和过长的参数压成一行并截断', () => {
    const summary = summarizeToolCall('Bash', { command: `echo 1\n${'x'.repeat(500)}` });

    expect(summary).not.toContain('\n');
    expect(summary.length).toBe(200);
    expect(summary.endsWith('…')).toBe(true);
  });
});


describe('会话回报：最近一次生效的判定和后续', () => {
  it('只映射最近的 applied 回报，整理中和失败仍保留它，不带入新暂存回报', () => {
    const { db, subject, reporter } = reportFixture();
    try {
      const base = { issueId: 'i', sessionId: subject.id, reporterSessionId: reporter.id, turn: 1, verification: 'none' as const, conclusion: '早先回报', createdAt: T };
      db.insert(sessionReports).values({ ...base, id: 'old', status: 'applied', development: 'none', appliedAt: T }).run();
      const applied = { ...base, id: 'latest', status: 'applied' as const, development: 'done' as const, verification: 'done' as const, verdict: 'needs_user' as const, confirmItems: ['iPhone 键盘'], conclusion: '已检查，待真机确认', outcome: { followUp: 'verification' as const }, followUpAt: T, appliedAt: '2026-11-12T00:00:00.000Z' };
      db.insert(sessionReports).values(applied).run();
      db.insert(sessionReports).values({ ...base, id: 'staged', status: 'staged', conclusion: '不应显示', createdAt: '2026-11-13T00:00:00.000Z' }).run();
      // The submissions each report wrote, in the order it wrote them; the older report's are not the latest's.
      const submission = (id: string, reportId: string, kind: 'artifacts' | 'review' | 'verification', createdAt: string) =>
        db.insert(submissions).values({ id, issueId: 'i', sessionId: subject.id, kind, number: 1, reportId, title: kind === 'artifacts' ? '设计稿' : null, verdict: kind === 'verification' ? 'needs_user' : null, createdAt }).run();
      submission('sub_old', 'old', 'review', T);
      submission('sub_art', 'latest', 'artifacts', applied.appliedAt);
      submission('sub_acc', 'latest', 'verification', applied.appliedAt);
      for (const status of ['reported', 'reporting', 'failed'] as const) {
        const report = toSessionView({ ...subject, reportStatus: status, reportError: status === 'failed' ? '回报超时' : null }, false, null, latestSubmissionsOf(db, [subject]).get(subject.id)).report;
        expect(report).toEqual({
          turnItemId: 2,
          status, error: status === 'failed' ? '回报超时' : null, conclusion: applied.conclusion, at: applied.appliedAt, id: 'latest', development: 'done', verification: 'done', verdict: 'needs_user', confirmItems: ['iPhone 键盘'], outcome: { followUp: 'verification' }, followUpAt: T,
          submissions: [{ id: 'sub_art', kind: 'artifacts', number: 1 }, { id: 'sub_acc', kind: 'verification', number: 1 }],
        });
      }
    } finally { db.$client.close(); }
  });

  it('未有 applied 回报时新字段为空；旧回报不补造 outcome，无回报不显示', () => {
    const { db, subject } = reportFixture();
    try {
      const empty = { turnItemId: null, id: null, development: null, verification: null, verdict: null, confirmItems: [], outcome: null, followUpAt: null, submissions: [] };
      expect(toSessionView(subject, false).report).toEqual({ status: 'reporting', error: null, conclusion: null, at: subject.updatedAt, ...empty });
      expect(toSessionView({ ...subject, reportStatus: null }, false).report).toBeNull();
      db.insert(sessionReports).values({ id: 'legacy', issueId: 'i', sessionId: subject.id, reporterSessionId: 'r', turn: 1, verification: 'none', conclusion: '旧回报', status: 'applied', createdAt: T, appliedAt: T }).run();
      expect(toSessionView(subject, false, null, latestSubmissionsOf(db, [subject]).get(subject.id)).report).toEqual({ status: 'reporting', error: null, conclusion: '旧回报', at: T, ...empty, turnItemId: 2, id: 'legacy', verification: 'none' });
    } finally { db.$client.close(); }
  });
});
