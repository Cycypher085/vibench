import type { Hello } from '@vibench/protocol';
import { asReplicaItems } from '@vibench/sessions';
import { describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import {
  CUT_POINTS,
  type CutPoint,
  cutNextSend,
  inputsInRecord,
  resendProblems,
} from '../src/cli/sessions-real-resend.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { startTestServer, type TestServer, waitFor } from './support/harness.ts';

// C4a of kb/plans/2026-12-07-runtime-layering/sessions-on-device.md: what the resend scenario of sessions-real.ts
// does, on the fake dispatcher. The real run (a real claude) is a step of its own; here the cut is checked to
// land where its name says, and the input to arrive once whichever it is.

const deviceId = loadFixture<Hello>('hello').dispatcher.id;

const connect = (s: TestServer): Promise<FakeDispatcher> =>
  s.connectDispatcher({
    prepare: (dispatcher) => dispatcher.replyWith('repo.status', 'result.repo.status'),
  });

async function startedSession(s: TestServer, dispatcher: FakeDispatcher): Promise<string> {
  const id = s.runtime.db.transaction((tx) =>
    s.runtime.agentSessions.sessions.open(tx, { owner: 'test', deviceId, cwd: '/Users/me/Code/demo', agent: 'claude' }),
  );
  await waitFor(() => dispatcher.commandsNamed('session.start')[0], 'session.start');
  dispatcher.emit('event.session.started', { sessionId: id });
  await dispatcher.waitForAck(id, 1);
  return id;
}

const sendsOf = (dispatchers: FakeDispatcher[], inputId: string) =>
  dispatchers.flatMap((dispatcher) =>
    dispatcher.commandsNamed('session.send').filter((command) => command.payload.inputId === inputId),
  );

describe.each(CUT_POINTS)('an input sent while the connection is cut %s', (point: CutPoint) => {
  it('the cut lands at its moment, and the input reaches the agent once, as one item, delivered', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const first = await connect(s);
    const id = await startedSession(s, first);
    const { sessions } = s.runtime.agentSessions;
    const cut = cutNextSend({ gateway: s.runtime.gateway, agentSessions: s.runtime.agentSessions, deviceId }, point);

    const input = s.runtime.db.transaction((tx) => sessions.send(tx, id, 'hello across the cut'));
    await cut.fired;
    expect(s.runtime.gateway.isOnline(deviceId)).toBe(false);
    await first.waitForClose();
    // What the device had by then, and what the server had of it.
    const written = point === 'before_write' ? 0 : 1;
    await waitFor(
      () => sendsOf([first], input).length === written || undefined,
      `${written} sends on the first connection`,
    );
    const replicaAtCut = s.runtime.db.select().from(asReplicaItems).where(eq(asReplicaItems.inputUuid, input)).all();
    // The server took the answer of the third moment, not what the device made of it.
    if (point === 'after_reply') expect(replicaAtCut).toEqual([]);

    const second = await connect(s);
    await waitFor(() => sessions.input(id, input)?.delivery === 'delivered' || undefined, 'the input delivered');

    // The device ran it once, whichever way it came: a send again of the same input id finds it done.
    expect(sendsOf([first, second], input)).toHaveLength(1);
    const items = s.runtime.db.select().from(asReplicaItems).where(eq(asReplicaItems.inputUuid, input)).all();
    expect(items).toHaveLength(1);
    expect(sessions.input(id, input)?.delivery).toBe('delivered');
    cut.restore();
  });

  it('only the first send is cut: the next goes through, and restore puts the wrapped functions back', async () => {
    const s = await startTestServer({}, undefined, { agentSessions: { tickMs: 0 } });
    const first = await connect(s);
    const id = await startedSession(s, first);
    const { sessions } = s.runtime.agentSessions;
    const { gateway, agentSessions } = s.runtime;
    const original = { sendCommand: gateway.sendCommand, onFrame: agentSessions.onFrame };
    const cut = cutNextSend({ gateway, agentSessions, deviceId }, point);
    s.runtime.db.transaction((tx) => sessions.send(tx, id, 'one'));
    await cut.fired;
    // The wrapper of the send is already gone; the one of the frames stays until restore.
    expect(gateway.sendCommand).toBe(original.sendCommand);
    cut.restore();
    expect(agentSessions.onFrame).toBe(original.onFrame);
  });
});

describe('the frames swallowed while the send is in flight', () => {
  it('are the rig device’s only: another device’s frames go through', async () => {
    const taken: [string, string][] = [];
    const gateway = {
      sendCommand: async (_deviceId: string, _name: string) => ({ ok: true }),
      disconnect: () => {},
    };
    const agentSessions = {
      onFrame: (device: string, frame: { kind: string }) => {
        taken.push([device, frame.kind]);
      },
    };
    // biome-ignore lint/suspicious/noExplicitAny: a stand-in for the two objects of the runtime the cut wraps.
    const rig = { gateway, agentSessions, deviceId: 'dsp_rig' } as any;
    const cut = cutNextSend(rig, 'after_reply');
    const sent = gateway.sendCommand('dsp_rig', 'sessions.send');
    // biome-ignore lint/suspicious/noExplicitAny: the frame is only looked at by its kind.
    const frame = (kind: string) => ({ kind }) as any;
    agentSessions.onFrame('dsp_rig', frame('sessions.replica'));
    agentSessions.onFrame('dsp_other', frame('sessions.replica'));
    agentSessions.onFrame('dsp_rig', frame('sessions.event'));
    agentSessions.onFrame('dsp_other', frame('sessions.event'));
    await sent;
    await cut.fired;
    cut.restore();
    expect(taken).toEqual([
      ['dsp_other', 'sessions.replica'],
      ['dsp_other', 'sessions.event'],
    ]);
  });
});

describe('inputsInRecord', () => {
  const claude = [
    { type: 'user', message: { role: 'user', content: 'Reference tok-1.' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'ACK' }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'tok-1' }] } },
  ];
  const codex = [
    { type: 'event_msg', payload: { type: 'user_message', message: 'Reference tok-1.' } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ text: 'Reference tok-1.' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ text: 'tok-1' }] } },
  ];
  const agy = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', content: '<USER_REQUEST>\nReference tok-1.\n</USER_REQUEST>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'tok-1' },
  ];
  const lines = (records: unknown[]) => records.map((record) => JSON.stringify(record)).join('\n');

  it('counts the user records that carry the token, in claude’s, codex’s and agy’s record', () => {
    // A tool result is a user record of claude's too: a token echoed there counts as one the agent was given.
    expect(inputsInRecord('claude', lines(claude), 'tok-1')).toBe(2);
    expect(inputsInRecord('claude', lines(claude.slice(0, 2)), 'tok-1')).toBe(1);
    expect(inputsInRecord('claude', lines(claude), 'tok-2')).toBe(0);
    expect(inputsInRecord('codex', lines(codex), 'tok-1')).toBe(1);
    expect(inputsInRecord('agy', lines(agy), 'tok-1')).toBe(1);
    expect(inputsInRecord('claude', '', 'tok-1')).toBe(0);
  });
});

describe('resendProblems', () => {
  const good = { inRecord: 1, itemsOnDevice: 1, itemsOnServer: 1, delivery: 'delivered' };

  it('is empty when each of the four holds, and names each that does not', () => {
    expect(resendProblems('after_write', good)).toEqual([]);
    expect(resendProblems('after_write', { ...good, inRecord: 2 })).toEqual([expect.stringContaining('2 times')]);
    expect(resendProblems('before_write', { ...good, inRecord: 0 })).toEqual([expect.stringContaining('0 times')]);
    expect(resendProblems('after_reply', { ...good, itemsOnDevice: 2 })).toEqual([expect.stringContaining('device')]);
    expect(resendProblems('after_reply', { ...good, itemsOnServer: 0 })).toEqual([expect.stringContaining('replica')]);
    expect(resendProblems('after_reply', { ...good, delivery: 'failed' })).toEqual([expect.stringContaining('failed')]);
    expect(resendProblems('after_reply', { ...good, delivery: undefined })).toEqual([
      expect.stringContaining('unknown'),
    ]);
  });
});
