import { statSync } from 'node:fs';
import { writeAgent } from '../src/agents/agy/agent-file.ts';
// The agy driver (kb/plans/2026-12-16-agy-integration/device-session.md): against a stand-in that runs as a
// real process and behaves as the guide measured, and for the order of things against one in memory.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JsonObject } from '@vibench/protocol';
import { AgyDriver, type StartAgy } from '../src/agents/agy/driver.ts';
import { agyEnvironment } from '../src/agents/agy/process.ts';
import type { AgentSession, DriverEvent, OpenOptions } from '../src/agents/interface.ts';
import type { RpcConnection, StdioRpcHandlers } from '../src/agents/stdio-rpc.ts';
import { createLogger } from '../src/log.ts';
import { processRecorder, readAgentProcesses, reapOrphans } from '../src/orphans.ts';
import { agyProgram, framesOf, startedOf, type FakeAgyScript, type Step } from './support/fake-agy.ts';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-agy-')));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const cwd = join(dir, 'project');
const home = join(dir, 'home', 'agy');
const state = join(dir, 'state');
mkdirSync(cwd);

const lines: string[] = [];
const log = createLogger('debug', (line) => lines.push(line));
const running: AgentSession[] = [];
beforeEach(() => void lines.splice(0));
afterEach(async () => {
  for (const session of running.splice(0)) await session.stop();
});

const options: OpenOptions = { permissions: 'full', cwd, planMode: false, model: 'gemini-4-neon', effort: 'low' };

interface Opened {
  session: AgentSession;
  events: DriverEvent[];
}

/** The program is written here, with empty lists: what they hold after is of this driver. */
function driverOf(script: FakeAgyScript = {}, proxy?: string): AgyDriver {
  const path = agyProgram(dir, script);
  return new AgyDriver(
    () => path,
    log,
    { home, proxy, record: processRecorder(state, log) },
    undefined,
    async () => [],
  );
}

async function open(script: FakeAgyScript = {}, more: Partial<OpenOptions> = {}, resume?: string): Promise<Opened> {
  const events: DriverEvent[] = [];
  const driver = driverOf(script);
  const listener = (event: DriverEvent) => void events.push(event);
  const session = resume
    ? await driver.resume({ agent: 'agy', agentSessionId: resume }, { ...options, ...more }, listener)
    : await driver.create({ ...options, ...more }, listener);
  running.push(session);
  return { session, events };
}

const steps = (...list: Step[]) => JSON.stringify(list);

describe('custom agent', () => {
  const root = join(dir, 'agy-agents');
  it('resume warms without an agent file or any additional directory', async () => {
    let prompts = 0;
    const start: StartAgy = (_path, _opts, proc, handlers) => {
      expect(proc.args).toEqual(['--dangerously-skip-permissions']);
      const fake = new HeldAgy(handlers);
      const request = fake.request.bind(fake);
      return Object.assign(fake, {
        async request(method: string) {
          if (method === 'session/prompt') prompts++;
          return request(method === 'session/resume' ? 'session/new' : method);
        },
      });
    };
    const driver = new AgyDriver(
      () => 'agy',
      log,
      { home, agentRoot: root },
      start,
      async () => [],
      async (ms) => {
        if (ms !== 300) await new Promise(() => {});
      },
    );
    const session = await driver.resume(
      { agent: 'agy', agentSessionId: 's' },
      { ...custom, prepareMcp: async () => ({ names: [['foo']], listed: Promise.resolve() }) },
      () => {},
    );
    await session.stop();
    expect(prompts).toBe(1);
    expect(existsSync(root)).toBe(false);
  });
  const custom: OpenOptions = {
    ...options,
    sessionId: 'as_1',
    systemPrompt: 'test',
    builtinTools: 'none',
    loadSettings: false,
    mcpStrict: true,
    mcpServers: [{ name: 'a_b', url: 'http://localhost:1234', bearerTokenEnv: 'KEY' }],
    env: { KEY: 'example-secret' },
  };
  it('accepts the project launch with settings and instructs agy to read the project rules', () => {
    const project = { ...custom, builtinTools: 'read_bash' as const, loadSettings: true };
    driverOf().assertSupported(project);
    const file = writeAgent(root, project, [['do_it']]);
    const text = readFileSync(file.path, 'utf8');
    file.remove();
    expect(text).toContain('read_file');
    expect(text).toContain('run_command');
    expect(text.endsWith('First read AGENTS.md in the working directory if it exists.')).toBe(true);
  });
  it('preserves arbitrary body bytes and private permissions', () => {
    const next = random(731);
    for (let i = 0; i < 40; i++) {
      const body =
        '---\n: "你好"\n' +
        Array.from({ length: i }, () => ['\n', '---', ':', '"', '🦊', ' '][Math.floor(next() * 6)]).join('');
      const file = writeAgent(root, { ...custom, systemPrompt: body }, [['do_it']]);
      const raw = readFileSync(file.path, 'utf8');
      expect(raw.slice(raw.indexOf('\n---\n\n') + 6)).toBe(body);
      expect(statSync(file.path).mode & 0o777).toBe(0o600);
      expect(statSync(file.dir).mode & 0o777).toBe(0o700);
      file.remove();
    }
  });
  for (const scenario of ['cancel', 'finished', 'timeout', 'exit', 'stop']) {
    it('warmup ' + scenario, async () => {
      const seen = Promise.withResolvers<void>();
      const controller = new AbortController();
      const delays: number[] = [];
      const wait = async (ms: number) => {
        delays.push(ms);
        if (ms === 10000 && scenario === 'timeout') return;
        if (ms !== 300) return new Promise<void>(() => {});
      };
      const events: DriverEvent[] = [];
      let path = '';
      let cancels = 0;
      const response = Promise.withResolvers<unknown>();
      const start: StartAgy = (_bin, _opts, proc, handlers) => {
        const fake = new HeldAgy(handlers);
        path = join(proc.args.at(-3)!, '.agents/agents/vibench-session.md');
        expect(readFileSync(path, 'utf8')).not.toContain('example-secret');
        expect(proc.env?.KEY).toBeUndefined();
        const request = fake.request.bind(fake);
        return Object.assign(fake, {
          async request(method: string, params: JsonObject) {
            if (method === 'session/new') expect(params.mcpServers).toEqual([]);
            if (method !== 'session/prompt') return request(method);
            expect(params.prompt).toEqual([{ type: 'text', text: 'Wait.' }]);
            handlers.message({
              method: 'session/update',
              params: { sessionId: 's', update: { sessionUpdate: 'usage_update', used: 500 } },
            });
            if (scenario === 'exit') {
              fake.exit();
              throw Error('gone');
            }
            if (scenario === 'stop') {
              controller.abort();
              throw Error('stopped');
            }
            if (scenario !== 'timeout') seen.resolve();
            if (scenario === 'finished') return { stopReason: 'end_turn' };
            return response.promise;
          },
          notification() {
            cancels++;
            response.resolve({ stopReason: 'cancelled' });
          },
        });
      };
      mkdirSync(join(root, 'orphan'), { recursive: true });
      const driver = new AgyDriver(
        () => 'agy',
        log,
        { home, agentRoot: root },
        start,
        async () => [],
        wait,
      );
      expect(existsSync(join(root, 'orphan'))).toBe(false);
      const opened = driver.create(
        {
          ...custom,
          signal: controller.signal,
          prepareMcp: async () => ({ names: [['do_it']], listed: seen.promise }),
        },
        (e) => events.push(e),
      );
      if (scenario === 'cancel' || scenario === 'finished') {
        const session = await opened;
        expect(events.map((e) => e.type)).toEqual(['spawned', 'started']);
        expect(delays).toContain(300);
        await session.stop();
      } else {
        if (scenario === 'timeout') await expect(opened).rejects.toMatchObject({ code: 'mcp_not_connected' });
        else await expect(opened).rejects.toThrow();
        expect(events.some((e) => e.type === 'started')).toBe(false);
      }
      expect(path).not.toBe('');
      expect(existsSync(path)).toBe(false);
      expect(events.some((e) => e.type === 'message')).toBe(false);
      expect(cancels).toBe(scenario === 'cancel' || scenario === 'timeout' ? 1 : 0);
    });
  }
});

/** Without the empty usage agy reports as a session opens. */
const messages = (events: DriverEvent[]) =>
  events.flatMap((event) => {
    if (event.type !== 'message') return [];
    const { method, params } = event.message as { method: string; params: Record<string, any> };
    return params.update?.used === 0 ? [] : [{ method, params }];
  });
const paramsOf = (events: DriverEvent[], wanted: string) =>
  messages(events).flatMap(({ method, params }) => (method === wanted ? [params] : []));
const ended = (events: DriverEvent[]) => paramsOf(events, 'vibench/turnEnded');
const updates = (events: DriverEvent[]) => paramsOf(events, 'session/update').map(({ update }) => update);
const texts = (events: DriverEvent[]) =>
  updates(events).flatMap((update) => (update.sessionUpdate === 'agent_message_chunk' ? [update.content.text] : []));

async function until(what: string, holds: () => boolean): Promise<void> {
  const deadline = Date.now() + 4000;
  while (!holds()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(5);
  }
}
const turnsEnded = (events: DriverEvent[], count: number) =>
  until(`${count} turns to end`, () => ended(events).length >= count);

describe('opening a session', () => {
  it('a new one: what agy is started with and asked, and started as the first event after spawned', async () => {
    const { session, events } = await open(
      {},
      {
        systemAppend: 'Be brief.',
        env: { VIBENCH_SESSION: 'as_1', VIBENCH_MCP: 'secret' },
        mcpServers: [{ name: 'coordinator', url: 'http://127.0.0.1:1/mcp', bearerTokenEnv: 'VIBENCH_MCP' }],
      },
    );
    await session.send('hello', [], 'in_1');
    await turnsEnded(events, 1);

    const [started] = startedOf(dir);
    expect(started!.args).toEqual(['acp', '--dangerously-skip-permissions', '--add-dir', home]);
    expect(started!.cwd).toBe(cwd);
    expect(started!.env).toMatchObject({
      VIBENCH_SESSION: 'as_1',
      BROWSER: '/usr/bin/false',
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    });
    expect(JSON.parse(readFileSync(join(home, '.agents', 'skills.json'), 'utf8'))).toEqual({
      exclude: ['herdr', 'herdr-coordinator'],
    });
    const sent = framesOf(dir).filter((frame) => frame.method);
    expect(sent.every((frame) => frame.jsonrpc === '2.0')).toBe(true);
    expect(sent.map((frame) => frame.method)).toEqual([
      'initialize',
      'session/new',
      'session/set_model',
      'session/set_mode',
      'session/prompt',
    ]);
    expect(sent[0]!.params.clientCapabilities).toHaveProperty('elicitation.form');
    expect(sent[1]!.params).toEqual({
      cwd,
      mcpServers: [
        {
          type: 'http',
          name: 'coordinator',
          url: 'http://127.0.0.1:1/mcp',
          headers: [{ name: 'Authorization', value: 'Bearer secret' }],
        },
      ],
      _meta: { antigravity: { systemPrompt: { append: 'Be brief.' } } },
    });
    expect(sent[2]!.params.modelId).toBe('gemini-4-neon-low');
    expect(sent[3]!.params.modeId).toBe('accept-edits');

    expect(events.map((event) => event.type)).toEqual([
      'spawned',
      'started',
      ...events.slice(2).map(() => 'message' as const),
    ]);
    expect(events[1]).toEqual({
      type: 'started',
      agentSessionId: sent[2]!.params.sessionId,
      cwd,
      model: 'gemini-4-neon',
      effort: 'low',
    });
    expect(texts(events)).toEqual(['hello']);
    expect(ended(events)).toMatchObject([{ inputIds: ['in_1'], stopReason: 'end_turn', interrupted: false }]);
    expect(lines.join('')).not.toContain('secret');
  });

  it('a resumed one gets its model and mode again, and no system prompt', async () => {
    const { events } = await open({ known: ['conv-1'] }, { systemAppend: 'Be brief.' }, 'conv-1');
    const sent = framesOf(dir);
    expect(sent.map((frame) => frame.method)).toEqual([
      'initialize',
      'session/resume',
      'session/set_model',
      'session/set_mode',
    ]);
    expect(sent[1]!.params).toEqual({ sessionId: 'conv-1', cwd, mcpServers: [] });
    expect(sent[2]!.params).toEqual({ sessionId: 'conv-1', modelId: 'gemini-4-neon-low' });
    expect(events[1]).toMatchObject({
      type: 'started',
      agentSessionId: 'conv-1',
      model: 'gemini-4-neon',
      effort: 'low',
    });
  });

  it('a session agy has no record of: the resume fails with its reason, no new session is made', async () => {
    const events: DriverEvent[] = [];
    const resumed = driverOf().resume({ agent: 'agy', agentSessionId: 'gone' }, options, (event) => events.push(event));
    await expect(resumed).rejects.toMatchObject({
      code: 'invalid_command',
      message: expect.stringContaining('Failed to read session gone'),
    });
    expect(framesOf(dir).map((frame) => frame.method)).toEqual(['initialize', 'session/resume']);
    expect(events.map((event) => event.type)).toEqual(['spawned', 'exited']);
  });

  it('session/new without models is asked for once more in the same process', async () => {
    await open({ withoutModels: 1 });
    expect(framesOf(dir).map((frame) => frame.method)).toEqual([
      'initialize',
      'session/new',
      'session/new',
      'session/set_model',
      'session/set_mode',
    ]);
    expect(startedOf(dir)).toHaveLength(1);
  });

  it('still without models: it fails for the directory, not as an unknown model', async () => {
    await expect(open({ withoutModels: 2 })).rejects.toMatchObject({ message: 'agy 没有返回模型目录' });
  });

  it('not signed in', async () => {
    await expect(open({ signedOut: true })).rejects.toMatchObject({ code: 'agent_not_authenticated' });
  });

  it.each([
    ['an unknown model', { model: 'gemini-9' }, 'model_unavailable'],
    ['a model of another company', { model: 'claude-opus-5-5', effort: 'medium' }, 'model_unavailable'],
    ['an effort it does not have', { model: 'gemini-4-carbon', effort: 'xhigh' }, 'effort_unsupported'],
  ])('%s is refused', async (_case, choice, code) => {
    await expect(open({}, choice)).rejects.toMatchObject({ code });
  });

  it.each([
    ["nothing chosen: agy's default", 'gemini-4-carbon-high', {}, 'gemini-4-carbon', 'high'],
    ['a default that is not Gemini: the first Gemini', 'claude-opus-5-5-medium', {}, 'gemini-4-neon', 'high'],
    ['no effort chosen: the first agy lists', undefined, { model: 'gemini-4-carbon' }, 'gemini-4-carbon', 'medium'],
    [
      'a model without efforts',
      undefined,
      { model: 'gemini-pro-orchestrator-neon' },
      'gemini-pro-orchestrator-neon',
      undefined,
    ],
  ])('%s; started says what the session runs at', async (_case, current, choice, model, effort) => {
    const { events } = await open({ current }, { model: undefined, effort: undefined, ...choice });
    const set = framesOf(dir).find((frame) => frame.method === 'session/set_model')!;
    expect(set.params.modelId).toBe(effort ? `${model}-${effort}` : model);
    const started = events.find((event) => event.type === 'started')!;
    expect(started).toMatchObject({ model });
    // Absent, not null or empty: session.started refuses those.
    expect('effort' in started ? started.effort : 'absent').toBe(effort ?? 'absent');
  });

  it.each<[string, Partial<OpenOptions>]>([
    ['read permissions', { permissions: 'read' }],
    ['a command line of its own', { cli: '/bin/x' }],
    ['a system prompt', { systemPrompt: 'x' }],
    ['strict MCP', { mcpStrict: true }],
    ['no settings', { loadSettings: false }],
    ['fewer tools', { builtinTools: 'none' as OpenOptions['builtinTools'] }],
  ])('%s: refused before anything is started', async (_case, refused) => {
    const driver = driverOf();
    expect(() => driver.assertSupported({ ...options, ...refused })).toThrow(
      expect.objectContaining({ code: 'capability_unavailable' }),
    );
    await expect(driver.create({ ...options, ...refused }, () => {})).rejects.toMatchObject({
      code: 'capability_unavailable',
    });
    expect(startedOf(dir)).toEqual([]);
  });
});

describe('turns', () => {
  it('an input in the middle of a turn joins it: one turn with both, though the first prompt returned early', async () => {
    const { session, events } = await open();
    await session.send(steps({ say: 'working', id: 'step-1' }), [], 'in_1');
    await until('the first text', () => framesOf(dir).some((frame) => frame.method === 'session/prompt'));
    await session.send(steps({ say: 'both', id: 'step-2' }, { return: 'end_turn' }), [], 'in_2');
    await turnsEnded(events, 1);
    expect(messages(events).map((message) => message.method)).toEqual([
      'vibench/turnStarted',
      'session/update',
      'session/update',
      'vibench/turnEnded',
    ]);
    expect(texts(events)).toEqual(['working', 'both']);
    expect(ended(events)[0]).toMatchObject({ inputIds: ['in_1', 'in_2'], stopReason: 'end_turn' });
  });

  it('an input right after an interrupt goes out only once the cancelled prompt returned, in a turn of its own', async () => {
    const { session, events } = await open({ cancelMs: 60 });
    await session.send(steps(), [], 'in_1');
    const interrupted = session.interrupt();
    await Promise.all([interrupted, session.send('next', [], 'in_2')]);
    await turnsEnded(events, 2);
    const order = framesOf(dir).flatMap((frame) =>
      frame.returned ? ['returned'] : /prompt|cancel/.test(frame.method ?? '') ? [frame.method] : [],
    );
    expect(order).toEqual(['session/prompt', 'session/cancel', 'returned', 'session/prompt', 'returned']);
    expect(ended(events)).toMatchObject([
      { inputIds: ['in_1'], stopReason: 'cancelled', interrupted: true },
      { inputIds: ['in_2'], stopReason: 'end_turn', interrupted: false },
    ]);
  });

  it('an interrupt while idle sends nothing: a cancel would end the commands left running', async () => {
    const { session, events } = await open();
    await session.interrupt();
    await session.send('hello');
    await turnsEnded(events, 1);
    await session.interrupt();
    await session.send('again');
    await turnsEnded(events, 2);
    expect(framesOf(dir).some((frame) => frame.method === 'session/cancel')).toBe(false);
  });

  it('a prompt agy refuses ends its turn with the error', async () => {
    const { session, events } = await open();
    await session.send(steps({ error: { code: -32603, message: 'no quota' } }), [], 'in_1');
    await turnsEnded(events, 1);
    expect(ended(events)).toEqual([
      {
        turnId: expect.any(String),
        inputIds: ['in_1'],
        interrupted: false,
        error: { code: -32603, message: 'no quota' },
      },
    ]);
  });

  it('a turn that ends in an executor error failed, whatever its stopReason', async () => {
    const { session, events } = await open();
    const error = '⚠ agent executor error: model unreachable';
    await session.send(steps({ say: 'trying', id: 'a' }, { say: `\n${error}`, id: 'b' }, { return: 'end_turn' }));
    await turnsEnded(events, 1);
    await session.send('fine');
    await turnsEnded(events, 2);
    expect(ended(events).map((end) => [end.stopReason, end.error])).toEqual([
      ['end_turn', { message: error }],
      ['end_turn', undefined],
    ]);
  });

  it('compaction: /compact as a prompt, then compacted before the end of its turn', async () => {
    const { session, events } = await open();
    await session.compact();
    await turnsEnded(events, 1);
    expect(framesOf(dir).find((frame) => frame.method === 'session/prompt')!.params.prompt).toEqual([
      { type: 'text', text: '/compact' },
    ]);
    const own = messages(events).filter((message) => message.method.startsWith('vibench/'));
    expect(own.map((message) => message.method)).toEqual([
      'vibench/turnStarted',
      'vibench/compacted',
      'vibench/turnEnded',
    ]);
    expect(new Set(own.map((message) => message.params.turnId)).size).toBe(1);
  });

  it('no compaction in the middle of a turn', async () => {
    const { session } = await open();
    await session.send(steps());
    await expect(session.compact()).rejects.toMatchObject({ code: 'invalid_command' });
  });

  it('images go with any input, read when it is sent', async () => {
    const path = join(dir, 'red.png');
    writeFileSync(path, Buffer.from([1, 2, 3]));
    const { session, events } = await open();
    await session.send('first');
    await turnsEnded(events, 1);
    await session.send('look', [{ path, mime: 'image/png' }]);
    await turnsEnded(events, 2);
    expect(framesOf(dir).filter((frame) => frame.method === 'session/prompt')[1]!.params.prompt).toEqual([
      { type: 'text', text: 'look' },
      { type: 'image', mimeType: 'image/png', data: 'AQID' },
    ]);
    const missing = session.send('look', [{ path: join(dir, 'none.png'), mime: 'image/png' }]);
    await expect(missing).rejects.toMatchObject({ code: 'path_not_found' });
    expect(framesOf(dir).filter((frame) => frame.method === 'session/prompt')).toHaveLength(2);
  });

  it('a permission asked for all the same is allowed, and said in the log', async () => {
    const { session } = await open();
    const ask = {
      method: 'session/request_permission',
      params: {
        options: [
          { optionId: 'no', kind: 'reject_once' },
          { optionId: 'yes', kind: 'allow_once' },
        ],
      },
    };
    await session.send(steps({ ask }, { ask: { method: 'fs/read_text_file', params: {} } }));
    await until('both answers', () => framesOf(dir).filter((frame) => typeof frame.id === 'string').length === 2);
    expect(framesOf(dir).filter((frame) => typeof frame.id === 'string')).toEqual([
      { jsonrpc: '2.0', id: '1', result: { outcome: { outcome: 'selected', optionId: 'yes' } } },
      { jsonrpc: '2.0', id: '2', error: { code: -32601, message: 'Method not found: fs/read_text_file' } },
    ]);
    expect(lines.filter((line) => line.includes('WARN'))).toHaveLength(2);
  });

  it('stdout lines that are not JSON are skipped; only their number is logged', async () => {
    const { session, events } = await open();
    await session.send(steps({ line: 'Sign in at https://x/?state=private' }, { say: 'ok' }, { return: 'end_turn' }));
    await turnsEnded(events, 1);
    expect(texts(events)).toEqual(['ok']);
    await session.stop();
    expect(events.at(-1)).toEqual({ type: 'exited', exitCode: 0, signal: null });
    expect(lines.join('')).toContain('"lines":1');
    expect(lines.join('')).not.toContain('private');
  });
});

describe('what is reported', () => {
  const report = async (...list: Step[]) => {
    const { session, events } = await open();
    await session.send(steps(...list, { return: 'end_turn' }));
    await turnsEnded(events, 1);
    return events;
  };
  const tool = (update: JsonObject): Step => ({ update: { toolCallId: 'c1', ...update } });

  it('the pieces of one text as one message; thoughts, settings and tool states on the way are left out', async () => {
    const events = await report(
      { update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hm' } } },
      { say: 'one ', id: 'a' },
      { update: { sessionUpdate: 'current_mode_update', currentModeId: 'x' } },
      { say: 'text', id: 'a' },
      { say: 'another', id: 'b' },
      tool({
        sessionUpdate: 'tool_call',
        name: 'run_command',
        status: 'in_progress',
        args: { a: 1 },
        rawInput: { a: 1 },
      }),
      tool({ sessionUpdate: 'tool_call_update', status: 'pending' }),
      tool({ sessionUpdate: 'tool_call_update', status: 'completed', rawOutput: { exit_code: 3 } }),
      { say: 'last', id: 'b' },
      { update: { sessionUpdate: 'usage_update', used: 5, size: 10 } },
    );
    expect(updates(events)).toEqual([
      { sessionUpdate: 'agent_message_chunk', messageId: 'a', content: { type: 'text', text: 'one text' } },
      { sessionUpdate: 'agent_message_chunk', messageId: 'b', content: { type: 'text', text: 'another' } },
      {
        turnId: ended(events)[0]!.turnId,
        toolCallId: 'c1',
        sessionUpdate: 'tool_call',
        name: 'run_command',
        status: 'in_progress',
        rawInput: { a: 1 },
      },
      {
        turnId: ended(events)[0]!.turnId,
        toolCallId: 'c1',
        sessionUpdate: 'tool_call_update',
        status: 'completed',
        rawOutput: { exit_code: 3 },
      },
      { sessionUpdate: 'agent_message_chunk', messageId: 'b', content: { type: 'text', text: 'last' } },
      { sessionUpdate: 'usage_update', used: 5, size: 10 },
    ]);
  });

  it('an upstream error agy retries goes to the log, the text around it stays', async () => {
    const events = await report(
      { say: '\n⚠ API error (att', id: 'a' },
      { say: 'empt 1): 503\n', id: 'a' },
      { say: 'the answer', id: 'a' },
    );
    expect(texts(events).join('')).toBe('\nthe answer');
    expect(lines.filter((line) => line.includes('API error (attempt 1): 503'))).toHaveLength(1);
  });

  it('a diff as the number of its lines; long texts of a tool are cut', async () => {
    const long = 'x'.repeat(70_000);
    const events = await report(
      tool({
        sessionUpdate: 'tool_call_update',
        status: 'completed',
        content: [{ type: 'diff', path: '/a.txt', oldText: 'one\ntwo\nthree\n', newText: 'one\nTWO\nthree\nfour\n' }],
      }),
      tool({ sessionUpdate: 'tool_call_update', status: 'completed', rawOutput: { output: long, exit_code: 0 } }),
    );
    const [diff, cut] = updates(events).filter((update) => update.toolCallId);
    expect(diff!.content).toEqual([{ type: 'diff', path: '/a.txt', added: 2, removed: 1 }]);
    expect(cut).toMatchObject({ truncated: true, rawOutput: { output: 'x'.repeat(65_536), exit_code: 0 } });
  });
});

describe('the end of the process', () => {
  it('stop in the middle of a turn: what was said is reported, the turn gets no end', async () => {
    const { session, events } = await open();
    await session.send(steps({ say: 'half' }));
    await until('the tool', () => framesOf(dir).some((frame) => frame.method === 'session/prompt'));
    await Bun.sleep(0);
    await session.stop();
    expect(ended(events)).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'exited', exitCode: 0, signal: null });
    await expect(session.send('late')).rejects.toMatchObject({ code: 'session_not_found' });
  });

  it('stop gives agy the time to store the conversation: it exits by itself, not by a signal', async () => {
    const { session, events } = await open({ storeMs: 200 });
    await session.stop();
    expect(events.at(-1)).toEqual({ type: 'exited', exitCode: 0, signal: null });
  });

  it('agy exits by itself in the middle of a turn', async () => {
    const { session, events } = await open();
    await session.send(steps({ say: 'half' }, { exit: 3 }));
    await until('the exit', () => events.at(-1)?.type === 'exited');
    expect(texts(events)).toEqual(['half']);
    expect(ended(events)).toEqual([]);
    expect(events.at(-1)).toMatchObject({ exitCode: 3, error: { message: expect.any(String) } });
  });

  // That a group left behind is ended, for every agent: orphans.test.ts.
  it('the record of its process is read back, and left alone while its dispatcher is there', async () => {
    const { events } = await open();
    const spawned = events[0] as { type: 'spawned'; pid: number };
    const ours = () => readAgentProcesses(state).groups.filter((group) => group.record.pid === spawned.pid);
    expect(ours()).toMatchObject([{ record: { agent: 'agy', pid: spawned.pid } }]);
    running.splice(0);
    // Held by this process, as by a dispatcher that is still there: it is left alone.
    await reapOrphans(state, log, 300);
    expect(ours()).toHaveLength(1);
    process.kill(-spawned.pid, 'SIGKILL');
    await until('the exit', () => events.at(-1)?.type === 'exited');
    expect(ours()).toEqual([]);
  });
});

describe('the environment', () => {
  const inherited = {
    PATH: '/bin',
    GEMINI_API_KEY: 'k',
    GOOGLE_API_KEY: 'k',
    GOOGLE_APPLICATION_CREDENTIALS: '/k',
    AGY_ADC_AUTH: '1',
    GEMINI_HOME: '/elsewhere',
    HTTP_PROXY: 'http://dispatcher:1',
    https_proxy: 'http://dispatcher:1',
    ALL_PROXY: 'socks5://dispatcher:1',
    no_proxy: 'localhost',
  };
  const own = { AGY_CLI_DISABLE_AUTO_UPDATE: 'true', BROWSER: '/usr/bin/false' };

  it.each([
    ['not set', undefined, {}],
    ['none', 'none', {}],
    ['an address', 'http://proxy:7890', { HTTP_PROXY: 'http://proxy:7890', HTTPS_PROXY: 'http://proxy:7890' }],
  ])("agy_proxy %s: the dispatcher's own proxy and every key are gone", (_case, proxy, added) => {
    expect(agyEnvironment(proxy, inherited)).toEqual({ PATH: '/bin', ...own, ...added });
  });

  it('agy_proxy reaches the session and both commands of an inspection', async () => {
    const driver = driverOf({}, 'http://proxy:7890');
    await driver.inspect(AbortSignal.timeout(5000));
    running.push(await driver.create(options, () => {}));
    const proxies = startedOf(dir).map(({ args, env }) => [args[0], env.HTTPS_PROXY]);
    expect(proxies).toHaveLength(3);
    expect(Object.fromEntries(proxies)).toEqual({
      '--version': 'http://proxy:7890',
      models: 'http://proxy:7890',
      acp: 'http://proxy:7890',
    });
  });
});

describe('agent.inspect', () => {
  const inspect = (script?: FakeAgyScript) => driverOf(script).inspect(AbortSignal.timeout(5000));

  it('the version and the Gemini models with their efforts; no session is made', async () => {
    expect(await inspect()).toEqual({
      agent: 'agy',
      installed: true,
      version: '1.5.32',
      authenticated: true,
      account: null,
      models: [
        {
          id: 'gemini-4-neon',
          displayName: 'Gemini 4 Neon',
          isDefault: true,
          efforts: ['low', 'medium', 'high', 'xhigh'],
          defaultEffort: 'high',
        },
        {
          id: 'gemini-4-carbon',
          displayName: 'Gemini 4 Carbon',
          isDefault: false,
          efforts: ['low', 'medium', 'high'],
          defaultEffort: 'medium',
        },
        { id: 'gemini-pro-orchestrator-neon', displayName: 'Orchestrator (Neon)', isDefault: false, efforts: [] },
      ],
    });
    expect(startedOf(dir).map(({ args }) => args)).toEqual(expect.arrayContaining([['--version'], ['models']]));
    expect(framesOf(dir)).toEqual([]);
  });

  it("not signed in: asked of a session under a temporary directory, not read from agy's text", async () => {
    expect(await inspect({ signedOut: true })).toMatchObject({
      installed: true,
      authenticated: false,
      models: [],
      error: { code: 'agent_not_authenticated' },
    });
    const probe = startedOf(dir).find(({ args }) => args[0] === 'acp')!;
    expect(probe.args).toEqual(['acp', '--gemini-dir', expect.stringContaining('vibench-agy-probe-')]);
    expect(existsSync(probe.args[2]!)).toBe(false);
  });

  it('agy models failing while signed in is a failed inspection, not a sign-out', async () => {
    await expect(inspect({ modelsExit: 2 })).rejects.toMatchObject({ code: 'internal_error' });
  });

  it('not installed', async () => {
    const none = new AgyDriver(() => undefined, log, { home });
    expect(await none.inspect(AbortSignal.timeout(1000))).toMatchObject({ installed: false });
    const gone = new AgyDriver(() => join(dir, 'no-such'), log, { home });
    expect(await gone.inspect(AbortSignal.timeout(1000))).toMatchObject({ installed: false });
  });
});

/** agy in memory: the test decides when each prompt returns. */
class HeldAgy implements RpcConnection {
  pid = 1;
  open = true;
  skippedLines = 0;
  readonly prompts: { text: string; settle: (stopReason: string) => void }[] = [];
  cancels = 0;
  constructor(private readonly handlers: StdioRpcHandlers) {}
  async request(method: string): Promise<unknown> {
    if (method !== 'session/new') return {};
    const model = { modelId: 'gemini-4-neon-low', name: '' };
    return { sessionId: 's', models: { availableModels: [model], currentModelId: model.modelId } };
  }
  send(_method: string, params: JsonObject, { answered }: Parameters<RpcConnection['send']>[2] = {}) {
    const [{ text }] = params.prompt as [{ text: string }];
    const prompt = {
      text,
      settle: (stopReason: string) => {
        this.prompts.splice(this.prompts.indexOf(prompt), 1);
        answered!({ result: { stopReason } });
      },
    };
    this.prompts.push(prompt);
    return { written: Promise.resolve(), response: new Promise<never>(() => {}) };
  }
  notification(): void {
    this.cancels += 1;
  }
  async respond(): Promise<void> {}
  exit(): void {
    if (!this.open) return;
    this.open = false;
    this.handlers.exit({ code: 0, signal: null });
  }
  async close(): Promise<void> {
    this.exit();
  }
}

/** Numbers in [0, 1) that are the same on every run (mulberry32). */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('any order of inputs, interrupts, returns and the exit', () => {
  async function play(seed: number) {
    const next = random(seed);
    let agy!: HeldAgy;
    const start: StartAgy = (_path, _options, _process, handlers) => (agy = new HeldAgy(handlers));
    const events: DriverEvent[] = [];
    const driver = new AgyDriver(
      () => 'agy',
      log,
      { home },
      start,
      async () => [],
    );
    const session = await driver.create(options, (event) => events.push(event));
    const delivered = new Set<string>();
    const sends: Promise<void>[] = [];
    /** Open prompts agy was told to cancel: none may be joined by a new one before they returned. */
    const cancelled = new Set<string>();
    const settle = async () => {
      await new Promise((done) => setImmediate(done));
      for (const prompt of agy.prompts)
        if (cancelled.size && !cancelled.has(prompt.text)) return 'joined a cancelled turn';
      return undefined;
    };
    for (let at = 0; at < 25; at++) {
      const dice = next();
      if (dice < 0.4) {
        const id = `in_${at}`;
        sends.push(
          session.send(id, [], id).then(
            () => void delivered.add(id),
            () => {},
          ),
        );
      } else if (dice < 0.6) {
        const before = agy.cancels;
        void session.interrupt();
        await settle();
        if (agy.cancels > before) for (const prompt of agy.prompts) cancelled.add(prompt.text);
      } else if (dice < 0.97) {
        const prompt = agy.prompts[Math.floor(next() * agy.prompts.length)];
        if (prompt) {
          prompt.settle(cancelled.delete(prompt.text) ? 'cancelled' : 'end_turn');
        }
      } else agy.exit();
      expect(await settle()).toBeUndefined();
    }
    const exited = !agy.open;
    if (!exited) {
      while (agy.prompts.length) {
        agy.prompts[0]!.settle('end_turn');
        await settle();
      }
      await Promise.all(sends);
    }
    return { events, delivered, exited, session };
  }

  it('turns begin and end in pairs, and an input is in one turn at most', async () => {
    let turns = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { events, delivered, exited } = await play(seed);
      let current: string | undefined;
      const inputs: string[] = [];
      for (const { method, params } of messages(events)) {
        if (method === 'vibench/turnStarted') {
          expect(current).toBeUndefined();
          current = params.turnId;
        } else if (method === 'vibench/turnEnded') {
          expect(current).toBe(params.turnId);
          current = undefined;
          inputs.push(...params.inputIds);
          turns += 1;
        }
      }
      expect(new Set(inputs).size).toBe(inputs.length);
      // Only the exit leaves a turn without its end, and an input without its turn.
      if (!exited) {
        expect(current).toBeUndefined();
        expect(new Set(inputs)).toEqual(delivered);
      }
    }
    expect(turns).toBeGreaterThan(300);
  });
});
it('keeps noninteractive sessions in text and restores plan mode', async () => {
  await open({ known: ['s'] }, { interactive: false, planMode: true }, 's');
  const frames = framesOf(dir);
  expect(frames[0]!.params.clientCapabilities).not.toHaveProperty('elicitation');
  expect(frames.find((f) => f.method === 'session/set_mode')!.params.modeId).toBe('plan');
});
it('answers the original string id and withdraws on interrupt', async () => {
  let rpc!: StdioRpcHandlers;
  const replies: unknown[] = [];
  const driver = new AgyDriver(
    () => 'fake',
    log,
    { home },
    (_p, _o, _c, h) => {
      rpc = h;
      return Object.assign(new HeldAgy(h), {
        respond: async (...args: unknown[]) => {
          replies.push(args);
        },
      });
    },
  );
  const events: DriverEvent[] = [];
  const session = await driver.create(options, (e) => events.push(e));
  running.push(session);
  await session.send('ask');
  const ask = () => rpc.message({ method: 'elicitation/create', id: '1', params: { sessionId: 's' } });
  ask();
  const request = events.find((e) => e.type === 'request')!;
  await session.answer(request.requestId, { action: 'cancel' });
  expect(replies).toEqual([['1', { action: 'cancel' }]]);
  ask();
  await session.interrupt();
  expect(events.at(-1)).toMatchObject({ type: 'request_cancelled', reason: 'interrupted' });
});
