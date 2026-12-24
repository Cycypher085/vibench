import { eq } from 'drizzle-orm';
import type { SessionEvent } from '@vibench/sessions';
import { describe, expect, it } from '@vibench/test-kit';
import { deriveView as claudeView } from '../src/agents/claude/view.ts';
import { codexAdapter } from '../src/agents/codex/adapter.ts';
import { type ContextUsageObservation, sessions } from '../src/db/schema.ts';
import { mergeContextUsage } from '@vibench/sessions';
import { toSessionView } from '../src/domain/views.ts';
import { withFacts } from '../src/domain/issue-sessions/facts.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { type TestServer, createIssue, createProject, startSession, startTestServer } from './support/harness.ts';
import { openStream } from './support/stream.ts';
import { runEngine, settles, startedBy } from './support/engine.ts';
import { sleep } from './support/wait.ts';
import claudeFixture from './fixtures/context-usage/claude.json';
import codexFixture from './fixtures/context-usage/codex.json';
import usageLimitHit from './fixtures/usage-limit-hit.json';

// A session's context usage (kb/plans/2026-10-26-issue-column-redesign/session-context-usage.md): the server keeps
// the raw token counts the agent reported and sends a whole percent, worked out per agent the way
// its terminal shows it. The messages are the context probe's raw ones (private archive: 2026-10-26-ctx-probe.md,
// fixtures/context-usage/): Claude Code 2.1.310 and codex-cli 0.164.0.

type Json = Record<string, any>;
type CodexEntry = { step: string | null; message: Json };

const claude: Json = claudeFixture;
const codex = codexFixture as unknown as Record<'main' | 'luna' | 'autoCompact', CodexEntry[]>;

const AT = '2026-10-26T15:39:05.286Z';
const LATER = '2026-10-26T15:40:00.000Z';
const claudeContext = { interruptPending: false, resumed: false };
const THREAD = codex.main[0]!.message.params.threadId as string;
const codexContext = { agentSessionId: THREAD, interruptPending: false, resumed: true };

function messageEvent(message: Json): SessionEvent {
  return {
    kind: 'event',
    name: 'session.message',
    sessionId: 's',
    seq: 1,
    ts: AT,
    payload: { message },
  } as SessionEvent;
}

const fromClaude = (message: Json) => claudeView(messageEvent(message), claudeContext).contextUsage;
const fromCodex = (message: Json) => codexAdapter.deriveView(messageEvent(message), codexContext);

const byType = (messages: Json[], type: string) => messages.filter((message) => message.type === type);
const turn1 = claude.opus55.turn1 as Json[];
const [firstAssistant] = byType(turn1, 'assistant');
const firstResult = byType(turn1, 'result')[0]!;

/** The probe's Codex notifications of one step, by method. */
function codexStep(
  run: Array<{ step: string | null; message: Json }>,
  step: string,
  method = 'thread/tokenUsage/updated',
): Json[] {
  return run.filter((entry) => entry.step === step && entry.message.method === method).map((entry) => entry.message);
}
const lastTokens = (message: Json) => message.params.tokenUsage.last.totalTokens as number;
const mainUsage = codexStep(codex.main, 'Reply with just OK.');
const after = (tokens: number) => mainUsage.find((message) => lastTokens(message) === tokens)!;

describe('Claude 的 view：assistant 消息给出用量和模型，result 给出窗口', () => {
  it('主循环 assistant 消息的用量是 input、cache 写、cache 读三项之和，不含 output；同一次调用拆成的几条消息数相同', () => {
    expect(byType(turn1, 'assistant').map(fromClaude)).toEqual([
      { usedTokens: 31912, model: 'claude-opus-5-5', cacheTtlMinutes: 60 },
      { usedTokens: 31912, model: 'claude-opus-5-5', cacheTtlMinutes: 60 },
    ]);
    expect(
      byType(claude.opus55.turn2 as Json[], 'assistant').map((message) => fromClaude(message)?.usedTokens),
    ).toEqual([32808, 55833, 55833, 74754, 74754]);
  });

  it('优先一小时写入，其次五分钟；只读缓存沿用上一条 TTL', () => {
    const observe = (hour: number, five: number) => fromClaude({
      ...firstAssistant, message: { ...firstAssistant!.message, usage: { ...firstAssistant!.message.usage,
        cache_creation: { ephemeral_1h_input_tokens: hour, ephemeral_5m_input_tokens: five } } },
    });
    expect(observe(1, 1)?.cacheTtlMinutes).toBe(60);
    const short = mergeContextUsage(null, observe(0, 2), AT);
    expect(short?.cacheTtlMinutes).toBe(5);
    expect(mergeContextUsage(short, observe(0, 0), LATER)).toEqual(short);
  });

  it('子 Agent 的消息不给（parent_tool_use_id 不为 null）', () => {
    expect(fromClaude({ ...firstAssistant, parent_tool_use_id: 'toolu_01Explore' })).toBeUndefined();
  });

  it('<synthetic> 的消息不给：它不是一次 API 调用，用量全是 0', () => {
    expect(claude.synthetic.message.model).toBe('<synthetic>');
    expect(fromClaude(claude.synthetic)).toBeUndefined();
    // Even if it carried numbers, it says nothing about the context.
    const usage = {
      input_tokens: 2,
      cache_creation_input_tokens: 19227,
      cache_read_input_tokens: 12683,
      output_tokens: 8,
    };
    expect(fromClaude({ ...claude.synthetic, message: { ...claude.synthetic.message, usage } })).toBeUndefined();
    // Usage limit: the synthetic assistant message has no usage at all (CLI 2.1.300).
    expect(fromClaude((usageLimitHit as Json)['94'])).toBeUndefined();
  });

  it('没有 usage 或 usage 读不出来的 assistant 消息不给，也不报错', () => {
    expect(
      claudeView(loadFixture<SessionEvent>('event.session.message.assistant'), claudeContext).contextUsage,
    ).toBeUndefined();
    const withUsage = (usage: unknown) =>
      fromClaude({ ...firstAssistant, message: { ...firstAssistant!.message, usage } });
    expect(withUsage(null)).toBeUndefined();
    expect(
      withUsage({ input_tokens: '2', cache_creation_input_tokens: 19227, cache_read_input_tokens: 12683 }),
    ).toBeUndefined();
    expect(withUsage({ input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 })).toBeUndefined();
    // A gateway that reports no cache fields: what there is counts.
    expect(withUsage({ input_tokens: 31912, output_tokens: 8 })).toEqual({
      usedTokens: 31912,
      model: 'claude-opus-5-5',
    });
  });

  it('result 给出各模型的窗口和 canonicalModel：1M 的 opus-5-5、带 [1m] 的 key、200K 的 haiku 4.5', () => {
    expect(fromClaude(firstResult)).toEqual({
      windows: { 'claude-opus-5-5': { contextWindow: 1000000, canonicalModel: 'claude-opus-5-5' } },
    });
    expect(fromClaude(byType(claude.opus55_1m.turn1 as Json[], 'result')[0]!)).toEqual({
      windows: { 'claude-opus-5-5[1m]': { contextWindow: 1000000, canonicalModel: 'claude-opus-5-5' } },
    });
    expect(fromClaude(byType(claude.haiku45.turn1 as Json[], 'result')[0]!)).toEqual({
      windows: { 'claude-haiku-4-5-20251001': { contextWindow: 200000, canonicalModel: 'claude-haiku-4-5' } },
    });
  });

  it('modelUsage 是空对象（/clear 那个回合）时不给；窗口读不出来的模型跳过', () => {
    const clearResult = byType(claude.clear.turn2 as Json[], 'result')[0]!;
    expect(clearResult.modelUsage).toEqual({});
    expect(fromClaude(clearResult)).toBeUndefined();
    const modelUsage = {
      a: { contextWindow: 0 },
      b: { contextWindow: '1000000' },
      c: null,
      d: { contextWindow: 200000 },
    };
    expect(fromClaude({ ...firstResult, modelUsage })).toEqual({ windows: { d: { contextWindow: 200000 } } });
    expect(fromClaude({ ...firstResult, modelUsage: 'x' })).toBeUndefined();
  });

  it('压缩（compact_boundary）把用量设成 null：手动和自动的都带 post_tokens，不用它；不带也一样', () => {
    const manual = claude.opus55.turn4.find((message: Json) => message.subtype === 'compact_boundary')!;
    const auto = claude.autoCompact.turn2.find((message: Json) => message.subtype === 'compact_boundary')!;
    expect([manual.compact_metadata.trigger, manual.compact_metadata.post_tokens]).toEqual(['manual', 11009]);
    expect([auto.compact_metadata.trigger, auto.compact_metadata.post_tokens]).toEqual(['auto', 21358]);
    expect(fromClaude(manual)).toEqual({ usedTokens: null });
    expect(fromClaude(auto)).toEqual({ usedTokens: null });
    const { post_tokens: _post, ...metadata } = manual.compact_metadata;
    expect(fromClaude({ ...manual, compact_metadata: metadata })).toEqual({ usedTokens: null });
  });

  it('/clear（conversation_reset）把用量设成 null', () => {
    const reset = claude.clear.turn2.find((message: Json) => message.type === 'conversation_reset')!;
    expect(fromClaude(reset)).toEqual({ usedTokens: null });
  });

  it('其余消息不给', () => {
    expect(claudeView(loadFixture<SessionEvent>('event.session.started'), claudeContext).contextUsage).toBeUndefined();
    expect(fromClaude({ type: 'system', subtype: 'init', model: 'claude-opus-5-5' })).toBeUndefined();
    expect(
      fromClaude({ type: 'user', parent_tool_use_id: null, message: { role: 'user', content: 'hi' } }),
    ).toBeUndefined();
  });
});

describe('Codex 的 view：本 thread 的 thread/tokenUsage/updated 给出用量和窗口', () => {
  it('取 last.totalTokens 和 modelContextWindow', () => {
    expect(fromCodex(after(20773)).contextUsage).toEqual({ usedTokens: 20773, windowTokens: 475000, cacheTtlMinutes: 60, estimated: false });
    expect(
      codexStep(codex.luna, '@read').map(
        (message) =>
          fromCodex({
            ...message,
            params: { ...message.params, threadId: THREAD },
          }).contextUsage,
      ),
    ).toEqual([
      { usedTokens: 23728, windowTokens: 258400, cacheTtlMinutes: 60, estimated: false },
      { usedTokens: 35564, windowTokens: 258400, cacheTtlMinutes: 60, estimated: false },
      { usedTokens: 35598, windowTokens: 258400, cacheTtlMinutes: 60, estimated: false },
    ]);
  });

  it('子线程的不给', () => {
    const message = after(20773);
    expect(
      fromCodex({ ...message, params: { ...message.params, threadId: '01a178f0-child' } }).contextUsage,
    ).toBeUndefined();
  });

  it('字段缺失、不是数字、不是正数时忽略这条，不报错', () => {
    const message = after(20773);
    const usage = message.params.tokenUsage;
    const variant = (tokenUsage: unknown) =>
      fromCodex({ ...message, params: { ...message.params, tokenUsage } }).contextUsage;
    expect(variant(undefined)).toBeUndefined();
    expect(variant(null)).toBeUndefined();
    expect(variant({ ...usage, last: undefined })).toBeUndefined();
    expect(variant({ ...usage, last: { ...usage.last, totalTokens: '20773' } })).toBeUndefined();
    expect(variant({ ...usage, last: { ...usage.last, totalTokens: 0 } })).toBeUndefined();
    expect(variant({ ...usage, modelContextWindow: null })).toBeUndefined();
    expect(variant({ ...usage, modelContextWindow: -1 })).toBeUndefined();
    expect(variant({ ...usage, modelContextWindow: Number.POSITIVE_INFINITY })).toBeUndefined();
    expect(fromCodex({ method: 'thread/tokenUsage/updated', params: null })).toEqual({
      items: [],
      toolResults: [],
      cancelledRequests: [],
      detachedRequests: [],
    });
  });

  it('压缩后补发的那条（其余分项全是 0，totalTokens 是估计）照样采用', () => {
    const [compacted] = codexStep(codex.main, '@compact');
    expect(compacted!.params.tokenUsage.last).toMatchObject({ totalTokens: 24008, inputTokens: 0, outputTokens: 0 });
    expect(fromCodex(compacted!).contextUsage).toEqual({ usedTokens: 24008, windowTokens: 475000, cacheTtlMinutes: 60, estimated: true });
    const [, , autoCompacted] = codexStep(codex.autoCompact, '@read');
    expect(
      fromCodex({ ...autoCompacted, params: { ...autoCompacted!.params, threadId: THREAD } }).contextUsage,
    ).toEqual({ usedTokens: 23144, windowTokens: 475000, cacheTtlMinutes: 60, estimated: true });
  });

  it('恢复 thread 时补发的那条给出数字，但不改回合状态：没有 turnActive、completedTurn，也没有条目', () => {
    const [replay] = codexStep(codex.main, 'resume');
    expect(replay!.params.turnId).toBe(after(20757).params.turnId);
    expect(fromCodex(replay!)).toEqual({
      retry: null,
      items: [],
      toolResults: [],
      cancelledRequests: [],
      detachedRequests: [],
      contextUsage: { usedTokens: 20757, windowTokens: 475000, cacheTtlMinutes: 60, estimated: false },
    });
  });
});

describe('mergeContextUsage：把 view 给出的变化合进库里的观测', () => {
  const opus = {
    usedTokens: 31912,
    windowTokens: 1000000,
    model: 'claude-opus-5-5',
    at: AT,
    cacheTtlMinutes: null,
  } satisfies ContextUsageObservation;
  const windows = (model: string, contextWindow: number, canonicalModel?: string) => ({
    windows: { [model]: { contextWindow, ...(canonicalModel ? { canonicalModel } : {}) } },
  });

  it('第一条 assistant 消息：有用量和模型，还没有窗口', () => {
    expect(mergeContextUsage(null, { usedTokens: 31912, model: 'claude-opus-5-5' }, AT)).toEqual({
      usedTokens: 31912,
      windowTokens: null,
      model: 'claude-opus-5-5',
      at: AT,
      cacheTtlMinutes: null,
    });
  });

  it('窗口按 model 精确匹配', () => {
    const before = { ...opus, windowTokens: null };
    expect(mergeContextUsage(before, windows('claude-opus-5-5', 1000000, 'claude-opus-5-5'), LATER)).toEqual({
      ...opus,
      at: LATER,
    });
  });

  it('精确匹配不到时按 canonicalModel 匹配：claude-opus-5-5 对 key claude-opus-5-5[1m]', () => {
    const before = { ...opus, windowTokens: null };
    expect(mergeContextUsage(before, windows('claude-opus-5-5[1m]', 1000000, 'claude-opus-5-5'), LATER)).toEqual({
      ...opus,
      at: LATER,
    });
  });

  it('匹配不到（别的模型、还不知道模型）时保留原来的窗口', () => {
    expect(mergeContextUsage(opus, windows('claude-haiku-4-5-20251001', 200000, 'claude-haiku-4-5'), LATER)).toBe(opus);
    const noModel = { ...opus, model: null, windowTokens: null };
    expect(mergeContextUsage(noModel, windows('claude-opus-5-5', 1000000), LATER)).toBe(noModel);
    expect(mergeContextUsage(null, windows('claude-opus-5-5', 1000000), LATER)).toBeNull();
  });

  it('换了模型：用量和模型跟着变，窗口等下一个 result', () => {
    const switched = mergeContextUsage(opus, { usedTokens: 27392, model: 'claude-haiku-4-5-20251001' }, LATER);
    expect(switched).toEqual({
      usedTokens: 27392,
      windowTokens: 1000000,
      model: 'claude-haiku-4-5-20251001',
      cacheTtlMinutes: null,
      at: LATER,
    });
    expect(
      mergeContextUsage(
        switched,
        {
          windows: {
            'claude-opus-5-5': { contextWindow: 1000000, canonicalModel: 'claude-opus-5-5' },
            'claude-haiku-4-5-20251001': { contextWindow: 200000, canonicalModel: 'claude-haiku-4-5' },
          },
        },
        LATER,
      ),
    ).toMatchObject({ usedTokens: 27392, windowTokens: 200000 });
  });

  it('压缩和清空之后用量是 null，窗口和模型不变', () => {
    expect(mergeContextUsage(opus, { usedTokens: null }, LATER)).toEqual({ ...opus, usedTokens: null, at: LATER });
  });

  it('Codex 一条通知同时给出用量和窗口', () => {
    expect(mergeContextUsage(null, { usedTokens: 20773, windowTokens: 475000 }, AT)).toEqual({
      usedTokens: 20773,
      windowTokens: 475000,
      model: null,
      at: AT,
      cacheTtlMinutes: null,
    });
  });

  it('没有带来变化时原样返回同一个对象，不写库（Codex 恢复时补发的数和库里相同）', () => {
    const stored = { usedTokens: 20757, windowTokens: 475000, model: null, at: AT };
    expect(mergeContextUsage(stored, { usedTokens: 20757, windowTokens: 475000 }, LATER)).toBe(stored);
    expect(mergeContextUsage(opus, { usedTokens: 31912, model: 'claude-opus-5-5' }, LATER)).toBe(opus);
    expect(mergeContextUsage(opus, windows('claude-opus-5-5', 1000000), LATER)).toBe(opus);
    expect(mergeContextUsage(opus, undefined, LATER)).toBe(opus);
    expect(mergeContextUsage(null, undefined, LATER)).toBeNull();
    expect(mergeContextUsage(null, { usedTokens: null }, LATER)).toBeNull();
  });
});

describe('toSessionView：按会话的 Agent 算出整数百分比', () => {
  async function rowOf(fields: Partial<typeof sessions.$inferInsert>) {
    const server = await startTestServer();
    const { sessionId } = await startSession(server);
    return server.runtime.db.update(sessions).set(fields).where(eq(sessions.id, sessionId)).returning().get()!;
  }
  const usage = (usedTokens: number | null, windowTokens: number | null) => ({
    usedTokens,
    windowTokens,
    model: null,
    at: AT,
  });
  const percentOf = async (agent: 'claude' | 'codex', contextUsage: ContextUsageObservation | null) =>
    toSessionView(await rowOf({ agent, contextUsage }), false).contextUsage;

  it('缓存到期按最后调用加保留时间计算，旧行默认一小时', async () => {
    for (const ttl of [undefined, 5, 60]) {
      const row = await rowOf({contextUsage: {...usage(100000,1000000), cacheTtlMinutes: ttl}});
      expect(toSessionView(row,false).promptCacheExpiresAt).toBe(new Date(Date.parse(AT) + (ttl ?? 60) * 60000).toISOString());
    }
  });

  it('Claude：用量除以模型窗口再四舍五入，和 statusline 的 used_percentage 相同', async () => {
    expect(await percentOf('claude', usage(33819, 1000000))).toMatchObject({ percent: 3 });
    expect(await percentOf('claude', usage(98402, 1000000))).toMatchObject({ percent: 10 });
    expect(await percentOf('claude', usage(74754, 1000000))).toMatchObject({ percent: 7 });
    expect(await percentOf('claude', usage(27392, 200000))).toMatchObject({ percent: 14 });
  });

  it('Codex：分子分母各扣掉 12000 的基线，和终端的「Context N% used」相同', async () => {
    expect(await percentOf('codex', usage(20773, 475000))).toMatchObject({ percent: 2 });
    expect(await percentOf('codex', usage(18302, 258400))).toMatchObject({ percent: 3 });
    expect(await percentOf('codex', usage(23728, 258400))).toMatchObject({ percent: 5 });
    expect(await percentOf('codex', usage(35598, 258400))).toMatchObject({ percent: 10 });
    // Below the baseline nothing the user did is in the context yet.
    expect(await percentOf('codex', usage(9000, 475000))).toMatchObject({ percent: 0 });
  });

  it('任一项不知道、窗口不大于 0、Codex 的窗口不大于基线时是 null', async () => {
    for (const [agent, value] of [
      ['claude', null],
      ['claude', usage(null, 1000000)],
      ['claude', usage(31912, null)],
      ['claude', usage(31912, 0)],
      ['codex', usage(null, 475000)],
      ['codex', usage(20773, null)],
      ['codex', usage(5000, 12000)],
      ['codex', usage(5000, 11000)],
    ] as const) {
      expect(await percentOf(agent, value)).toBeNull();
    }
  });

  it('结束了的会话照常给出最后一次的数', async () => {
    const row = await rowOf({ status: 'ended', endedAt: LATER, contextUsage: usage(74754, 1000000) });
    expect(toSessionView(row, false).contextUsage).toMatchObject({ percent: 7 });
    expect(toSessionView(row, true).contextUsage).toMatchObject({ percent: 7 });
  });
});

describe('ingest：会话的 contextUsage 随事件更新，推送只在百分比变化时发生', () => {
  const sessionOf = async (server: TestServer, sessionId: string) =>
    (await server.api.get(`/api/sessions/${sessionId}`)).body.session;
  // The session's facts, as the engine keeps them (the old module's row, the device's replica).
  const rowOf = (server: TestServer, sessionId: string) =>
    withFacts(server.runtime.db, server.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!);

  // The recorded results name the inputs of the session they were recorded in (user_message_uuids). The device takes
  // a turn's inputs by them: there they name none, and the one input the session has is taken.
  const replayed = (message: Json): Json => {
    if ((message as { type?: string }).type !== 'result') return message;
    const { user_message_uuids: _ids, ...rest } = message as Record<string, unknown>;
    return rest as Json;
  };

  async function replay(dispatcher: FakeDispatcher, sessionId: string, messages: Json[]): Promise<void> {
    let last = 0;
    for (const message of messages) last = dispatcher.emitMessage(sessionId, replayed(message)).seq;
    await dispatcher.waitForAck(sessionId, last);
  }

  it('第一个回合结束前没有数，result 给出窗口后才有；之后存的是原始数，不是百分比', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    expect((await sessionOf(server, sessionId)).contextUsage).toBeNull();

    await replay(dispatcher, sessionId, byType(turn1, 'assistant'));
    expect((await sessionOf(server, sessionId)).contextUsage).toBeNull();
    expect(rowOf(server, sessionId).contextUsage).toMatchObject({
      usedTokens: 31912,
      windowTokens: null,
      model: 'claude-opus-5-5',
    });

    await replay(dispatcher, sessionId, [firstResult]);
    expect((await sessionOf(server, sessionId)).contextUsage).toMatchObject({ percent: 3 });
    expect(rowOf(server, sessionId).contextUsage).toMatchObject({
      usedTokens: 31912,
      windowTokens: 1000000,
      model: 'claude-opus-5-5',
    });
  });

  it('同一回合几次 API 调用：百分比不变不推送，变了才推；回合进行中不会变成 null', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    await replay(dispatcher, sessionId, turn1);
    const stream = await openStream(server);

    // 32808 (3%), 55833 (6%) twice, 74754 (7%) twice, then the result. One at a time, as claude's calls come: the
    // device syncs what arrived together at once. Its end is taken once the session settles (on the device, its tick).
    for (const message of claude.opus55.turn2) await replay(dispatcher, sessionId, [message]);
    settles(server, dispatcher);
    // The last of them, however long the Reporter takes on a busy machine; then nothing more comes.
    await stream.waitForEvent('session.updated', (event) => event.session.report?.status === 'reported');
    await sleep(50);

    const pushed = stream.events.filter((event) => event.type === 'session.updated').map((event) => event.session);
    expect(pushed.map((session) => [session.busy, session.contextUsage?.percent])).toEqual([
      [true, 3], // the turn starts
      [true, 6],
      [true, 7],
      [false, 7], // the turn ends
      [false, 7], // Reporter starts
      [false, 7], // Reporter applies the result
    ]);
    expect(pushed.slice(-2).map((session) => session.report?.status)).toEqual([
      'reporting', 'reported',
    ]);
    await stream.close();
  });

  it('压缩之后到下一次调用之前没有数；下一次调用给出降下来的数', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    for (const turn of ['turn1', 'turn2', 'turn3'] as const) await replay(dispatcher, sessionId, claude.opus55[turn]);
    expect((await sessionOf(server, sessionId)).contextUsage).toMatchObject({ percent: 8 });

    await replay(dispatcher, sessionId, claude.opus55.turn4);
    expect((await sessionOf(server, sessionId)).contextUsage).toBeNull();
    expect(rowOf(server, sessionId).contextUsage).toMatchObject({ usedTokens: null, windowTokens: 1000000 });

    await replay(dispatcher, sessionId, claude.opus55.turn5);
    expect((await sessionOf(server, sessionId)).contextUsage).toMatchObject({ percent: 3 });
  });

  it('/clear 之后同样没有数，下一次调用回到起点；/clear 那个回合的空 modelUsage 不动窗口', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    await replay(dispatcher, sessionId, claude.clear.turn1);
    await replay(dispatcher, sessionId, claude.clear.turn2);
    expect((await sessionOf(server, sessionId)).contextUsage).toBeNull();
    await replay(dispatcher, sessionId, byType(claude.clear.turn3 as Json[], 'assistant'));
    expect((await sessionOf(server, sessionId)).contextUsage).toMatchObject({ percent: 3 });
    expect(rowOf(server, sessionId).contextUsage).toMatchObject({ usedTokens: 32549, windowTokens: 1000000 });
  });

  it('Dispatcher 重启后（只重发已确认的事件、补报进程没了）和会话结束后，数字还在', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    await replay(dispatcher, sessionId, turn1);
    await replay(dispatcher, sessionId, claude.opus55.turn2);
    const { lastSeq } = rowOf(server, sessionId);
    const stored = rowOf(server, sessionId).contextUsage;

    dispatcher.terminate();
    const reconnected = await server.connectDispatcher({
    });
    reconnected.emitMessage(sessionId, byType(claude.opus55.turn2 as Json[], 'assistant')[0]!, lastSeq - 2);
    reconnected.emit('event.session.ended.lost', { sessionId, seq: lastSeq + 1 });
    await reconnected.waitForAck(sessionId, lastSeq + 1);

    const session = await sessionOf(server, sessionId);
    expect(session.status).toBe('interrupted');
    expect(session.contextUsage).toMatchObject({ percent: 7 });
    expect(rowOf(server, sessionId).contextUsage).toEqual(stored);
  });

  it('重试从头开始，是一条新的 claude 会话：原来的数清掉，等新的调用和 result', async () => {
    const server = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(server);
    await replay(dispatcher, sessionId, turn1);
    const failed = dispatcher.emit('event.session.ended.failed', { sessionId });
    await dispatcher.waitForAck(sessionId, failed.seq);
    expect((await sessionOf(server, sessionId)).contextUsage).toMatchObject({ percent: 3 });

    expect((await startedBy(server, server.api.post(`/api/issues/${issue.id}/start`))).status).toBe(200);
    expect((await sessionOf(server, sessionId)).contextUsage).toBeNull();
    expect(rowOf(server, sessionId).contextUsage).toBeNull();
  });

  it('side 会话（找总结的 Side Agent）不记', async () => {
    const server = await startTestServer();
    const { dispatcher, sessionId } = await startSession(server);
    server.runtime.db.update(sessions).set({ role: 'side' }).where(eq(sessions.id, sessionId)).run();
    await replay(dispatcher, sessionId, turn1);
    expect(rowOf(server, sessionId).contextUsage).toBeNull();
  });

  it('Codex：本 thread 的通知更新数字；恢复后补发的同一个数不推送、不改回合状态、不写库', async () => {
    // A Codex session on the recorded thread (on the device engine it starts as one: it reads messages as the Agent
    // it was opened with).
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    const project = await createProject(server);
    const said = { agentSessionId: THREAD, cwd: project.path };
    const created = createIssue(server, project.id, { agent: 'codex', model: 'gpt-6.1-sol', start: true });
    const sessionId: string = (await startedBy(server, created, dispatcher, said)).run.session.id;
    await dispatcher.waitForAck(sessionId, 1);
    const compactTurn = codex.main.filter((entry) => entry.step === '@compact').map((entry) => entry.message);
    const nextTurn = codex.main
      .filter((entry) => entry.step === 'Reply with just OK.')
      .map((entry) => entry.message)
      .filter(
        (message) =>
          message.params.turnId === after(20757).params.turnId ||
          message.params.turn?.id === after(20757).params.turnId,
      );
    await replay(dispatcher, sessionId, compactTurn);
    expect((await sessionOf(server, sessionId)).contextUsage).toMatchObject({ percent: 3 }); // 24008 / 475000, less the baseline
    await replay(dispatcher, sessionId, nextTurn);
    const before = rowOf(server, sessionId);
    expect([before.turnActive, before.turnCount, before.contextUsage?.usedTokens]).toEqual([false, 2, 20757]);
    const stream = await openStream(server);

    const [resumeReplay] = codexStep(codex.main, 'resume');
    await replay(dispatcher, sessionId, [resumeReplay!]);
    await sleep(50);

    const afterReplay = rowOf(server, sessionId);
    expect([afterReplay.turnActive, afterReplay.turnCount]).toEqual([false, 2]);
    expect(afterReplay.contextUsage).toEqual(before.contextUsage);
    expect(stream.events.filter((event) => event.type === 'session.updated')).toEqual([]);
    await stream.close();
  });
});
