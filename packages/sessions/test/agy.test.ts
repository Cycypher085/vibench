import { describe, expect, it } from '@vibench/test-kit';
import fc from 'fast-check';
import { asc, eq } from 'drizzle-orm';
import { agyTurnReader, agyViewAdapter, asItems, type ItemData, type ViewContext } from '../src/index.ts';
import { fileTraces } from '../src/adapters/agy/index.ts';
import { MAX_SUMMARY_CHARS, MAX_TOOL_RESULT_CHARS } from '../src/items.ts';
import type { SessionEvent } from '../src/runner.ts';
import { toContextUsageView } from '../src/store.ts';
import { type FixtureName, fixtureEvents, loadFixture, messageOf } from './support/fixtures.ts';
import { type Rig, rig, DEVICE, openSession } from './support/host.ts';
import { play, turnsOf } from './support/play.ts';

// agy's adapter (kb/plans/2026-12-16-agy-integration/device-session.md「适配层」): the recordings, replayed through
// the driver's filter, as the timeline shows them; then each rule on messages written by hand.

const context: ViewContext = { agentSessionId: 'thread', interruptPending: false, resumed: false };
const message = (method: string, params: Record<string, unknown>): SessionEvent => ({
  kind: 'event',
  name: 'session.message',
  sessionId: 'as_agy',
  seq: 1,
  ts: '2026-12-16T03:00:00.000Z',
  payload: { message: { method, params } },
});
const update = (value: Record<string, unknown>) => message('session/update', { sessionId: 'thread', update: value });
const itemsOf = (r: Rig, sessionId: string) =>
  r.db.select().from(asItems).where(eq(asItems.sessionId, sessionId)).orderBy(asc(asItems.id)).all();
const derive = (event: SessionEvent, over: Partial<ViewContext> = {}) =>
  agyViewAdapter.deriveView(event, { ...context, ...over });

/** The session's lines as the timeline has them, the inputs left out, and what its tool calls returned. */
async function timeline(name: FixtureName) {
  const r = await rig();
  const { sessionId, inputs } = await play(r, name, { policy: { statusItems: true } });
  const items = itemsOf(r, sessionId);
  return { r, sessionId, inputs, items, lines: items.map((item) => item.data).filter((data) => data.kind !== 'user_message') };
}
const started = { kind: 'session_started', resumed: false, model: 'gemini-4-hydrogen' };
const completed = { kind: 'turn_end', outcome: 'completed', subtype: 'end_turn' };
const call = (toolUseId: string, name: string, summary: string, state: string) =>
  ({ kind: 'tool_call', toolUseId, name, summary, state }) as ItemData;

describe('the recordings on the timeline', () => {
  it('reads, edits, writes, a command that exits 3, then the reply as one text', async () => {
    const { lines, items } = await timeline('agy-tools');
    expect(lines).toEqual([
      started,
      call('call_5021816376829810247', 'read_file', 'a.txt', 'done'),
      call('call_8171005089799089061', 'edit_file', 'a.txt +1 −1', 'done'),
      call('call_3479904309562922910', 'write_file', 'b.txt +1 −0', 'done'),
      call('call_6016357478976305404', 'run_command', 'echo "S=$VIBENCH_SESSION"; git status --short; exit 3', 'error'),
      { kind: 'assistant_text', text: expect.stringMatching(/^Completed all four steps:[^]*PINEAPPLE$/) },
      completed,
    ]);
    const details = items.flatMap((item) => (item.data.kind === 'tool_call' ? [item.detail] : []));
    expect(details[0]).toEqual({
      input: { Path: '/tmp/vibench-fixture/repo/a.txt' },
      result: { text: 'Showing lines 1-3 of 3\n1: one\n2: two\n3: three', truncated: false },
    });
    expect(details[3]?.result).toEqual({
      text: 'Command exited with code 3.\n\nCommand output:\nS=as_probe\r\n M a.txt\r\n?? b.txt\r\n',
      truncated: false,
    });
  });

  it('an input sent while a turn runs belongs to that turn, for certain; the reply is the last text', async () => {
    const { r, inputs } = await timeline('agy-mid-turn');
    const turns = turnsOf(r.taken);
    expect(turns.map(({ inputs, inferred, unattributed }) => ({ inputs, inferred, unattributed }))).toEqual([
      { inputs: [inputs.a], inferred: [], unattributed: [] },
      { inputs: [inputs.b, inputs.c], inferred: [], unattributed: [] },
    ]);
    expect(turns.map((turn) => turn.reply)).toEqual(['OK PINEAPPLE', 'The command printed `done-sleeping`. BANANA\n\nPINEAPPLE']);
  });

  it('an interrupted turn ends interrupted and its running command unfinished; the next input is a turn of its own', async () => {
    const { r, lines } = await timeline('agy-interrupt');
    expect(lines).toEqual([
      started,
      call('call_15669397347829821093', 'run_command', 'sleep 47; echo never', 'unfinished'),
      { kind: 'interrupt' },
      { kind: 'turn_end', outcome: 'interrupted', subtype: 'cancelled' },
      { kind: 'assistant_text', text: 'OK' },
      completed,
    ]);
    expect(turnsOf(r.taken).map((turn) => [turn.outcome, turn.reply])).toEqual([
      ['interrupted', ''],
      ['completed', 'OK'],
    ]);
  });

  it('a compaction: its line, and no context usage until the next call', async () => {
    const { lines } = await timeline('agy-compact');
    expect(lines.slice(4)).toEqual([
      { kind: 'compaction', state: 'done', trigger: null, preTokens: null, postTokens: null, durationMs: null },
      completed,
      { kind: 'assistant_text', text: expect.stringContaining('contains:') },
      completed,
    ]);
    const usages = fixtureEvents(loadFixture('agy-compact')).flatMap((event) => {
      const usage = derive(event).contextUsage;
      return usage ? [usage.usedTokens] : [];
    });
    expect(usages).toEqual([10107, 10197, 12630, null, 11038]);
  });

  it('an MCP call is named by its server and tool', async () => {
    const { lines, items } = await timeline('agy-mcp');
    expect(lines[1]).toEqual(call('call_3894150931426297245', 'call_mcp_tool', 'vibench slow_echo', 'done'));
    expect(items.find((item) => item.data.kind === 'tool_call')?.detail?.result).toEqual({ text: 'echo:hey', truncated: false });
  });

  it('a command left running is unfinished at its turn\'s end, and takes its result whenever it comes', async () => {
    const { lines, items } = await timeline('agy-background');
    expect(lines.filter((line) => line.kind === 'tool_call')).toEqual([
      call('call_15536668852283745444', 'run_command', 'sleep 5884', 'error'),
    ]);
    expect(items.find((item) => item.data.kind === 'tool_call')?.detail?.result?.text).toMatch(/^Command was terminated by signal/);
    const at = fixtureEvents(loadFixture('agy-background')).findIndex((event) => messageOf(event).method === 'vibench/turnEnded');
    const r = await rig();
    const steps = loadFixture('agy-background').steps;
    let events = 0;
    const { sessionId } = await play(r, 'agy-background', { until: (step) => 'event' in steps[step]! && events++ > at });
    expect(itemsOf(r, sessionId).find((item) => item.data.kind === 'tool_call')?.data).toMatchObject({ state: 'unfinished' });
  });
});

describe("a turn's end", () => {
  const ended = (params: Record<string, unknown>) => {
    const view = derive(message('vibench/turnEnded', { turnId: 't', inputIds: [], interrupted: false, ...params }));
    expect([view.turnActive, view.completedTurn?.id]).toEqual([false, 't']);
    expect(view.completedTurn?.successful).toBe((view.items[0]!.data as { outcome: string }).outcome === 'completed');
    return view.items.map((item) => item.data);
  };

  it.each([
    ['end_turn', { stopReason: 'end_turn' }, 'completed', 'end_turn'],
    ['end_turn although interrupted: it was over first', { stopReason: 'end_turn', interrupted: true }, 'completed', 'end_turn'],
    ['cancelled by us', { stopReason: 'cancelled', interrupted: true }, 'interrupted', 'cancelled'],
    ['cancelled, not by us', { stopReason: 'cancelled' }, 'error', 'cancelled'],
    ['max_tokens', { stopReason: 'max_tokens' }, 'error', 'max_tokens'],
    ['a reason no one knows', { stopReason: 'later_word', interrupted: true }, 'error', 'later_word'],
    ['no reason', {}, 'error', 'unknown'],
  ])('%s', (_case, params, outcome, subtype) => {
    expect(ended(params)).toEqual([{ kind: 'turn_end', outcome: outcome as 'error', subtype }]);
  });

  it('an error wins over the reason, and its words are kept', () => {
    expect(ended({ stopReason: 'end_turn', error: { code: -32603, message: 'quota' } })).toEqual([
      { kind: 'turn_end', outcome: 'error', subtype: 'end_turn', errorText: 'quota' },
    ]);
    expect(ended({ error: { message: 'gone' } })).toEqual([
      { kind: 'turn_end', outcome: 'error', subtype: 'error', errorText: 'gone' },
    ]);
  });

  it('lists the inputs it handled, which agy has then taken', () => {
    const event = message('vibench/turnEnded', { turnId: 't', inputIds: ['a', 'b'], interrupted: false });
    expect(agyTurnReader.inputIds(event)).toEqual({ mentioned: ['a', 'b'], inHistory: [], handled: ['a', 'b'] });
    expect(agyTurnReader.inputIds(update({ sessionUpdate: 'usage_update', used: 1, size: 2 }))).toEqual({ mentioned: [], inHistory: [] });
    expect(agyTurnReader.mcpServers(event)).toBeUndefined();
  });
});

describe('a tool call', () => {
  const summary = (name: string, rawInput: Record<string, unknown>, title = 'Title') =>
    (derive(update({ sessionUpdate: 'tool_call', toolCallId: 'c', name, title, rawInput })).items[0]!.data as { summary: string }).summary;
  const result = (value: Record<string, unknown>, over: Partial<ViewContext> = {}) =>
    derive(update({ sessionUpdate: 'tool_call_update', toolCallId: 'c', name: 'run_command', status: 'completed', ...value }), over).toolResults;

  it.each([
    ['run_command', { CommandLine: 'cd /tmp/a\npnpm test &&\n  git diff' }, 'cd /tmp/a ; pnpm test && git diff'],
    ['read_file', { Path: '/tmp/a/b c.txt' }, 'b c.txt'],
    ['edit_file', { Path: 'b.ts', Target: 'x', Replacement: 'y' }, 'b.ts'],
    ['write_file', { Content: 'x' }, 'Title'],
    ['call_mcp_tool', { ServerName: 's', ToolName: 't', Arguments: {} }, 's t'],
    ['invoke_subagent', { Prompt: 'long' }, 'Title'],
    ['run_command', { CommandLine: 7 }, 'Title'],
  ])('%s %j', (name, input, expected) => {
    expect(summary(name, input)).toBe(expected);
  });

  it('without a title either, its name', () => {
    const view = derive(update({ sessionUpdate: 'tool_call', toolCallId: 'c', name: 'later_tool' }));
    expect(view.items[0]).toEqual({
      toolUseId: 'c',
      data: { kind: 'tool_call', toolUseId: 'c', name: 'later_tool', summary: 'later_tool', state: 'running' },
      detail: { input: {} },
    });
  });

  it.each([
    ['completed, exit 0', { rawOutput: { output: 'ok', exit_code: 0 } }, 'done', 'ok'],
    ['completed, exit 3', { rawOutput: { output: 'no', exit_code: 3 } }, 'error', 'no'],
    ['failed', { status: 'failed', rawOutput: 'why' }, 'error', 'why'],
    ['failed, with nothing said', { status: 'failed' }, 'error', ''],
    ['only content', { content: [{ type: 'content', content: { type: 'text', text: 'a' } }, { type: 'content', content: { type: 'image' } }] }, 'done', 'a\n[image]'],
    ['another shape of output', { rawOutput: { found: 2 } }, 'done', '{"found":2}'],
  ])('%s', (_case, value, state, text) => {
    expect(result(value)).toEqual([{ toolUseId: 'c', state: state as 'done', result: { text, truncated: false } }]);
  });

  it('one that fails because the user interrupted is unfinished, not failed', () => {
    expect(result({ status: 'failed' }, { interruptPending: true })[0]?.state).toBe('unfinished');
    expect(result({ rawOutput: { output: '', exit_code: 1 } }, { interruptPending: true })[0]?.state).toBe('error');
  });

  it('says when the output was cut, here or by the driver', () => {
    const long = 'x'.repeat(MAX_TOOL_RESULT_CHARS + 1);
    expect(result({ rawOutput: long })[0]?.result).toEqual({ text: long.slice(1), truncated: true });
    expect(result({ rawOutput: 'short', truncated: true })[0]?.result).toEqual({ text: 'short', truncated: true });
  });

  it('takes any message: never throws, a summary is one line and not too long', () => {
    const json = fc.dictionary(
      fc.constantFrom('toolCallId', 'name', 'title', 'status', 'rawInput', 'rawOutput', 'content', 'used', 'size'),
      fc.oneof(
        fc.jsonValue(),
        fc.string({ minLength: 190, maxLength: 260, unit: fc.constantFrom('a', '\n', '/', ' ', '\u{1f600}') }),
        fc.dictionary(fc.constantFrom('CommandLine', 'Path', 'ServerName', 'ToolName', 'output', 'exit_code'), fc.oneof(fc.jsonValue(), fc.string({ maxLength: 300, unit: fc.constantFrom('a', '\n', '/', '\u{1f600}') }))),
        fc.array(fc.record({ type: fc.constantFrom('diff', 'content'), path: fc.string(), added: fc.nat(), removed: fc.nat() })),
      ),
    );
    const kind = fc.constantFrom('tool_call', 'tool_call_update', 'agent_message_chunk', 'usage_update', 'other');
    const tool = fc.constantFrom('run_command', 'read_file', 'edit_file', 'write_file', 'call_mcp_tool');
    fc.assert(
      fc.property(kind, tool, json, (sessionUpdate, name, value) => {
        const view = derive(update({ toolCallId: 'c', name, ...value, sessionUpdate }));
        const summaries = [
          ...view.items.flatMap((item) => (item.data.kind === 'tool_call' ? [item.data.summary] : [])),
          ...view.toolResults.flatMap((patch) => (patch.summary === undefined ? [] : [patch.summary])),
        ];
        for (const text of summaries) {
          expect(text.length).toBeLessThanOrEqual(MAX_SUMMARY_CHARS);
          expect(text).not.toMatch(/[\r\n]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
        }
      }),
      { seed: 1216, numRuns: 2000 },
    );
  });

  it('names the files it changed and the commands it ran', () => {
    expect(fileTraces('edit_file', { Path: '/a' })).toEqual({ paths: ['/a'], commands: [], opened: [] });
    expect(fileTraces('write_file', { Path: '/b' })).toEqual({ paths: ['/b'], commands: [], opened: [] });
    expect(fileTraces('read_file', { Path: '/c' })).toEqual({ paths: [], commands: [], opened: ['/c'] });
    expect(fileTraces('run_command', { CommandLine: 'ls' })).toEqual({ paths: [], commands: ['ls'], opened: [] });
    expect(fileTraces('run_command', {})).toEqual({ paths: [], commands: [], opened: [] });
  });
});

describe('the context', () => {
  const usage = (value: Record<string, unknown>) => derive(update({ sessionUpdate: 'usage_update', ...value })).contextUsage;

  it('is what agy says it is; the 0 it opens a session with says nothing', () => {
    expect(usage({ used: 10214, size: 1048576 })).toEqual({ usedTokens: 10214, windowTokens: 1048576 });
    expect(usage({ used: 0, size: 1048576 })).toBeUndefined();
    expect(usage({ used: '1', size: 2 })).toBeUndefined();
    expect(usage({ used: 5, size: 0 })).toBeUndefined();
  });

  it('is shown as used / size, with no word on the prompt cache', () => {
    const seen = { usedTokens: 250, windowTokens: 1000, model: null, at: '2026-12-16T03:00:00.000Z' };
    expect(toContextUsageView('agy', seen)).toMatchObject({ percent: 25, promptCacheExpiresAt: null });
    expect(toContextUsageView('agy', { ...seen, usedTokens: null })).toMatchObject({ percent: null });
  });
});

it('a compaction begins with its turn', () => {
  const begun = message('vibench/turnStarted', { turnId: 't' });
  expect(derive(begun)).toMatchObject({ turnActive: true, items: [] });
  expect(derive(begun).compaction).toBeUndefined();
  expect(derive(begun, { compacting: true }).compaction).toEqual({ state: 'running', key: 't' });
});

it('images go with any input of a session, not only the first', async () => {
  const r = await rig();
  const { sessionId } = await play(r, 'agy-mcp');
  const images = [{ path: '/tmp/a.png', mime: 'image/png' as const }];
  expect(() => r.db.transaction((tx) => r.sessions.send(tx, sessionId, 'look', { images }))).not.toThrow();
});
it.each(['end_turn', 'cancelled'])('only the last completed plan survives %s', async (stopReason) => {
  const r = await rig();
  const id = openSession(r, { agent: 'agy', launch: { requests: 'ask', planMode: true } });
  await r.settle();
  const device = r.runner.device(DEVICE);
  device.emit(id, { name: 'session.started', payload: { agentSessionId: 'thread', cwd: '/tmp/work' } });
  for (const [Content, RequestFeedback] of [
    ['first', true],
    ['second', true],
    ['walkthrough', false],
  ] as const) {
    const event = update({
      sessionUpdate: 'tool_call_update',
      status: 'completed',
      toolCallId: Content,
      name: 'write_file',
      turnId: 't',
      rawInput: {
        Content,
        Path: RequestFeedback ? 'implementation_plan.md' : 'walkthrough.md',
        ArtifactMetadata: { RequestFeedback, UserFacing: true },
      },
    });
    device.emit(id, {
      name: 'session.message',
      payload: (event as Extract<SessionEvent, { name: 'session.message' }>).payload,
    });
  }
  device.emit(id, {
    name: 'session.message',
    payload: {
      message: {
        method: 'vibench/turnEnded',
        params: { turnId: 't', stopReason, interrupted: stopReason === 'cancelled' },
      },
    },
  });
  await r.settle();
  const requests = itemsOf(r, id).flatMap(({ data }) => (data.kind === 'request' ? [data.request] : []));
  expect(requests).toEqual(
    stopReason === 'cancelled' ? [] : [{ kind: 'plan', native: false, plan: { plan: 'second' } }],
  );
});
it('reads only Gemini windows', () => {
  expect(
    agyViewAdapter.readQuota?.(
      message('vibench/agyUsage', {
        buckets: [
          { id: '3p-5h', remaining_fraction: 0 },
          { id: 'gemini-5h', remaining_fraction: 0 },
          { id: 'gemini-weekly', remaining_fraction: 0.78, reset_time: '2026-12-21T03:22:36Z' },
        ],
      }),
    ),
  ).toEqual([
    { window: 'gemini-5h', usedPercent: 100, status: 'rejected', resetsAt: null },
    { window: 'gemini-weekly', usedPercent: 22, status: null, resetsAt: '2026-12-21T03:22:36.000Z' },
  ]);
});
