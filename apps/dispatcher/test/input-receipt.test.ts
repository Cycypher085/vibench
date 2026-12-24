import { expect, test } from 'bun:test';
import { tmpdir } from 'node:os';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { DriverEvent } from '../src/agents/interface.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { createLogger } from '../src/log.ts';
import { FakeSdk } from './support/fake-sdk.ts';

async function setup(acknowledge: boolean | 'queued' = false) {
  const sdk = new FakeSdk();
  sdk.acknowledge = acknowledge;
  const events: DriverEvent[] = [];
  const waiting = new Set<() => void>();
  const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory);
  const session = await driver.create({ permissions: 'full', cwd: tmpdir(), planMode: false }, e => {
    events.push(e);
    for (const wake of waiting) wake();
  });
  /** Resolves once the driver has passed on events that make check true: no waiting for time. */
  const forwarded = async (check: (messages: Record<string, unknown>[]) => boolean) => {
    const messages = () => events.flatMap(e => e.type === 'message' ? [e.message as Record<string, unknown>] : []);
    while (!check(messages())) await new Promise<void>(resolve => {
      const wake = () => { waiting.delete(wake); resolve(); };
      waiting.add(wake);
    });
  };
  return { sdk, session, events, forwarded };
}

test('compact uses the SDK input queue and its queued receipt', async () => {
  const { sdk, session } = await setup('queued');
  try {
    await session.compact();
    expect(sdk.inputs.at(-1)?.message.content).toBe('/compact');
  } finally { await session.stop(); }
});

function lifecycle(uuid: string, state = 'queued') {
  return { type: 'command_lifecycle', command_uuid: uuid, state, uuid: 'event-id', session_id: 'native' } as unknown as SDKMessage;
}

test('D1 queued alone acknowledges input without waiting for a user echo', async () => {
  const { session, forwarded } = await setup('queued');
  let accepted = false;
  const sent = session.send('think first').then(() => { accepted = true; }, error => error);
  await forwarded(messages => messages.some(m => m.type === 'command_lifecycle'));
  await session.stop();
  await sent;
  expect(accepted).toBe(true);
});

test('D2 legacy user echo still acknowledges input', async () => {
  const { session } = await setup(true);
  try { await session.send('legacy'); } finally { await session.stop(); }
});

test('D3 unrelated UUID and cancelled lifecycle do not acknowledge input', async () => {
  const { sdk, session, forwarded } = await setup();
  let accepted = false;
  const sent = session.send('pending').then(() => { accepted = true; }, error => error);
  await sdk.received(1);
  sdk.emit(lifecycle('unrelated'));
  sdk.emit({ type: 'command_lifecycle', command_uuid: sdk.inputs[0]!.uuid } as unknown as SDKMessage);
  sdk.emit(lifecycle(sdk.inputs[0]!.uuid!, 'cancelled'));
  await forwarded(messages => messages.length === 3);
  expect(accepted).toBe(false);
  await session.stop();
  expect(await sent).toMatchObject({ code: 'send_unknown' });
});

for (const echoFirst of [false, true]) test(`D4 receipt settles once with echoFirst=${echoFirst}`, async () => {
  const { sdk, session } = await setup();
  let accepted = 0;
  const sent = session.send('both').then(() => { accepted++; });
  await sdk.received(1);
  const input = sdk.inputs[0]!;
  const echo = { ...input, session_id: 'native' } as SDKMessage;
  const queued = lifecycle(input.uuid!);
  sdk.emit(echoFirst ? echo : queued);
  await sent;
  expect(accepted).toBe(1);
  sdk.emit(echoFirst ? queued : echo);
  await session.stop();
  expect(accepted).toBe(1);
});

const INPUT_ID = '3f2c8a1e-6b7d-4c9a-8e21-5d4f0b9a7c63';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

for (const acknowledge of [true, 'queued'] as const) test(`D6 an inputId (v23) is the uuid handed to the SDK; the receipt (${acknowledge === true ? 'user echo' : 'command_lifecycle'}) is matched on it`, async () => {
  const { sdk, session, forwarded } = await setup(acknowledge);
  try {
    await session.send('batch 3', undefined, INPUT_ID);
    expect(sdk.inputs.map(input => input.uuid)).toEqual([INPUT_ID]);
    // The receipt came from this forwarded message: it is there, carrying the id.
    await forwarded(messages => messages.some(m => (acknowledge === true ? m.uuid : m.command_uuid) === INPUT_ID));
  } finally { await session.stop(); }
});

test('D7 without an inputId every input gets a uuid of its own, as before', async () => {
  const { sdk, session } = await setup(true);
  try {
    await session.send('one');
    await session.send('two');
    const [first, second] = sdk.inputs.map(input => input.uuid!);
    expect(first).toMatch(UUID);
    expect(second).toMatch(UUID);
    expect(first).not.toBe(second);
  } finally { await session.stop(); }
});

test('D8 an inputId still waiting for its receipt is refused the second time; nothing more reaches claude', async () => {
  const { sdk, session } = await setup();
  try {
    const first = session.send('batch 3', undefined, INPUT_ID).then(() => 'accepted', error => error);
    await sdk.received(1);
    // Either the second send is refused, or its input reaches claude: whichever comes first, nothing hangs.
    const again = await Promise.race([
      session.send('batch 3 again', undefined, INPUT_ID).then(() => 'accepted', error => error),
      sdk.received(2).then(() => 'reached claude'),
    ]);
    expect(again).toMatchObject({ code: 'invalid_command' });
    expect(sdk.inputs.map(input => input.message.content)).toEqual(['batch 3']);
    sdk.emit(lifecycle(INPUT_ID));
    expect(await first).toBe('accepted');
  } finally { await session.stop(); }
});

test('D5 lifecycle messages are forwarded unchanged', async () => {
  const { sdk, session, events, forwarded } = await setup();
  const message = lifecycle('any', 'started');
  sdk.emit(message);
  await forwarded(messages => messages.length === 1);
  await session.stop();
  expect(events.find(e => e.type === 'message')).toEqual({ type: 'message', message });
});

// claude counts its thinking tokens every fraction of a second; nothing shows them, and each one passed on is written,
// synced and pushed (kb/plans/2026-12-22-server-speed.md「戊」).
test('D9 a count of thinking tokens is not passed on; its session id, the receipts and the messages after it are', async () => {
  const { sdk, session, events, forwarded } = await setup();
  const thinking = (session_id: string) => ({
    type: 'system', subtype: 'thinking_tokens', estimated_tokens: 50, estimated_tokens_delta: 50, uuid: 'count', session_id,
  } as unknown as SDKMessage);
  let accepted = false;
  const sent = session.send('think first').then(() => { accepted = true; }, error => error);
  await sdk.received(1);
  const queued = lifecycle(sdk.inputs[0]!.uuid!);
  const other = { type: 'system', subtype: 'status', status: 'requesting', uuid: 'after', session_id: 'moved' } as unknown as SDKMessage;
  sdk.emit(thinking('native'));
  sdk.emit(queued);
  sdk.emit(thinking('moved'));
  sdk.emit(other);
  await forwarded(messages => messages.some(m => m.uuid === 'after'));
  await session.stop();
  await sent;
  expect(accepted).toBe(true);
  const passed = events.flatMap(e => e.type === 'message' ? [(e.message as { uuid: string }).uuid]
    : e.type === 'agent_session_changed' ? [e.agentSessionId] : []);
  expect(passed.slice(-3)).toEqual(['event-id', 'moved', 'after']);
  expect(passed).not.toContain('count');
});
