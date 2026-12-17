import { describe, expect, it } from '@vibench/test-kit';
import fc from 'fast-check';
import type { SessionEvent } from '../src/runner.ts';
import { claudeTurnReader, codexTurnReader } from '../src/index.ts';
import { fixtureEvents, inputIdsOf, loadFixture, messageOf } from './support/fixtures.ts';

// The adapters' three readers for the package (kb/plans/coordinator/sessions-package.md, step 2):
// the input ids a native message mentions and the ones a turn's end lists; the pieces of a turn's
// reply; session.started's MCP servers. The expectations are written by hand from the samples.

const results = (name: Parameters<typeof loadFixture>[0]) =>
  fixtureEvents(loadFixture(name)).filter((event) => messageOf(event).type === 'result');

// Final queued receipt in F7, at-once/run-1/before.events.jsonl.
const receipt = {
  type: 'command_lifecycle',
  command_uuid: '2c320c9d-7f81-48d6-a5a1-273d815c0e4f',
  state: 'queued',
  uuid: '156802ae-4ce9-4c8f-a1af-bd562624c86d',
  session_id: '30f306cc-8ffc-42f0-8a34-a1064d6615d1',
};
const native = (message: Record<string, unknown>): SessionEvent => ({
  kind: 'event',
  name: 'session.message',
  sessionId: 'as_fixture',
  seq: 1,
  ts: '2026-12-01T00:00:00Z',
  payload: { message },
});

describe.each([
  {
    agent: 'claude',
    reader: claudeTurnReader,
    fixture: 'claude-idle',
    expected: ['1f06b323-4796-4b8a-b06d-ea7afd25af54'],
  },
  { agent: 'codex', reader: codexTurnReader, fixture: 'codex-turns', expected: [] },
] as const)('$agent input history', ({ reader, fixture, expected }) => {
  it('only reports inputs with evidence in the recorded messages', () => {
    const events = fixtureEvents(loadFixture(fixture));
    expect(events.flatMap((event) => reader.inputIds(event).inHistory)).toEqual(expected);
    expect(reader.inputIds(native(receipt)).inHistory).toEqual([]);
  });

  it('every id reported in history is mentioned', () => {
    const message = fc.record({
      type: fc.constantFrom('user', 'result', 'command_lifecycle', 'system'),
      isReplay: fc.boolean(),
      uuid: fc.oneof(fc.string(), fc.jsonValue()),
      command_uuid: fc.uuid(),
      user_message_uuid: fc.uuid(),
      user_message_uuids: fc.array(fc.uuid()),
    });
    fc.assert(
      fc.property(message, (value) => {
        const ids = reader.inputIds(native(value));
        return ids.inHistory.every((id) => ids.mentioned.includes(id));
      }),
      { seed: 277 },
    );
  });
});

describe('claude: input ids', () => {
  it('reports only echoed inputs in history and still mentions every user message UUID', () => {
    const fixture = loadFixture('claude-interrupt-tool');
    const inputs = inputIdsOf(fixture);
    const events = fixtureEvents(fixture);
    expect(events.flatMap((event) => claudeTurnReader.inputIds(event).inHistory)).toEqual([inputs.a, inputs.b]);
    for (const event of events.filter((event) => messageOf(event).type === 'user'))
      expect(claudeTurnReader.inputIds(event).mentioned).toContain(messageOf(event).uuid);
  });

  it('a result lists every input its turn handled, the one that joined mid-turn too', () => {
    const fixture = loadFixture('claude-mid-turn');
    const ids = inputIdsOf(fixture);
    const [result] = results('claude-mid-turn');
    expect(claudeTurnReader.inputIds(result!).handled).toEqual([
      '12e63314-9f7f-4402-8255-55ba37551dbf',
      'c028602f-4a09-485d-848f-1f8f9862849b',
    ]);
    expect([ids.a, ids.b]).toEqual(['12e63314-9f7f-4402-8255-55ba37551dbf', 'c028602f-4a09-485d-848f-1f8f9862849b']);
  });

  it('two inputs sent at once: each result lists only its own', () => {
    const [alpha, beta] = results('claude-two-at-once');
    expect(claudeTurnReader.inputIds(alpha!).handled).toEqual(['d326ffc6-2a0d-4ae8-8c74-6ed37e7031ff']);
    expect(claudeTurnReader.inputIds(beta!).handled).toEqual(['c686ed17-ef9a-49bc-aa26-5180a27410c0']);
  });

  it('the turn claude opens itself after a background task: its result has no list, which is not an empty one', () => {
    const [first, own] = results('claude-background');
    expect(claudeTurnReader.inputIds(first!).handled).toEqual(['daab7572-467f-419f-a8b0-564dffa6f595']);
    expect(claudeTurnReader.inputIds(own!).handled).toBeUndefined();
    const empty = { ...own!, payload: { message: { ...messageOf(own!), user_message_uuids: [] } } } as typeof own;
    expect(claudeTurnReader.inputIds(empty!).handled).toEqual([]);
  });

  it('the lifecycle, the echo and the messages of the turn mention the input; only a result says which turn handled it', () => {
    const fixture = loadFixture('claude-idle');
    const id = inputIdsOf(fixture).a!;
    const events = fixtureEvents(fixture);
    const mentioning = events.filter((event) => claudeTurnReader.inputIds(event).mentioned.includes(id));
    expect(
      mentioning.map((event) => [messageOf(event).type, messageOf(event).subtype ?? messageOf(event).state ?? null]),
    ).toEqual([
      ['command_lifecycle', 'queued'],
      ['command_lifecycle', 'started'],
      ['system', 'init'],
      ['user', null],
      ['assistant', null],
      ['result', 'success'],
      ['command_lifecycle', 'completed'],
    ]);
    expect(events.filter((event) => claudeTurnReader.inputIds(event).handled !== undefined)).toHaveLength(1);
  });

  it('a tool result is a user message too: its own uuid is no input of ours, and other events mention nothing', () => {
    const started = fixtureEvents(loadFixture('claude-idle'))[0]!;
    expect(claudeTurnReader.inputIds(started)).toEqual({ mentioned: [], inHistory: [] });
  });
});

describe('claude: the reply', () => {
  it('talk, a tool call, one line: the result is the last text only', () => {
    const [talk, paragraphs] = results('claude-replies');
    expect(claudeTurnReader.reply(talk!)).toEqual({ text: 'FINAL-LINE', final: true });
    expect(claudeTurnReader.reply(paragraphs!)).toEqual({
      text: 'ALPHA PARAGRAPH\n\nBETA PARAGRAPH\n\nGAMMA PARAGRAPH',
      final: true,
    });
  });

  it('a turn interrupted before any text has no result text', () => {
    const [interrupted] = results('claude-interrupt-early');
    expect(claudeTurnReader.reply(interrupted!)).toBeUndefined();
  });

  it('only results carry the reply', () => {
    const events = fixtureEvents(loadFixture('claude-replies'));
    expect(events.filter((event) => claudeTurnReader.reply(event) !== undefined)).toHaveLength(2);
  });
});

describe('codex', () => {
  const thread = (name: Parameters<typeof loadFixture>[0]) => {
    const started = fixtureEvents(loadFixture(name))[0]!;
    return started.name === 'session.started' ? started.payload.agentSessionId : '';
  };

  it('the commentary is no piece of the reply; each turn’s final answer is', () => {
    const events = fixtureEvents(loadFixture('codex-turns'));
    const pieces = events.flatMap((event) => codexTurnReader.reply(event, thread('codex-turns')) ?? []);
    expect(pieces).toEqual([
      { text: 'coordinator status: all quiet', final: true },
      { text: expect.stringMatching(/^APPEND[0-9A-F]{8}$/), final: true },
    ]);
  });

  it('without phase every agentMessage is a piece that is not final', () => {
    const events = fixtureEvents(loadFixture('codex-no-phase'));
    expect(events.flatMap((event) => codexTurnReader.reply(event, thread('codex-no-phase')) ?? [])).toEqual([
      { text: 'I’ll call the coordinator’s status_read tool once.\n', final: false },
      { text: 'coordinator status: all quiet', final: false },
    ]);
  });

  it('another thread’s message is not the session’s reply', () => {
    const events = fixtureEvents(loadFixture('codex-turns'));
    expect(events.flatMap((event) => codexTurnReader.reply(event, 'another-thread') ?? [])).toEqual([]);
  });

  it('mentions no input id and lists none', () => {
    for (const event of fixtureEvents(loadFixture('codex-interrupt')))
      expect(codexTurnReader.inputIds(event)).toEqual({ mentioned: [], inHistory: [] });
  });
});

describe('MCP servers of session.started', () => {
  it('claude: as the Dispatcher reported them', () => {
    const [started] = fixtureEvents(loadFixture('claude-idle'));
    expect(claudeTurnReader.mcpServers(started!)).toEqual([{ name: 'coordinator', status: 'connected' }]);
  });

  it('claude without MCP servers, and codex, cannot tell', () => {
    const [plain] = fixtureEvents(loadFixture('claude-replies'));
    expect(claudeTurnReader.mcpServers(plain!)).toBeUndefined();
    const [codex] = fixtureEvents(loadFixture('codex-turns'));
    expect(codexTurnReader.mcpServers(codex!)).toBeUndefined();
  });
});
