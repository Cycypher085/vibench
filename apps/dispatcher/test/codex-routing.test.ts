import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { JsonObject } from '@vibench/protocol';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { RpcError } from '../src/agents/codex/transport.ts';
import type { DriverEvent, OpenOptions } from '../src/agents/interface.ts';
import { readAgentProcesses } from '../src/orphans.ts';
import { FakeCodex } from './support/fake-codex.ts';
import { stubbornCodex } from './support/stubborn-codex.ts';

// Codex fetches its workspace routing over the network when it starts, and answers account/read only then (seconds,
// or an error). A session opens without that answer: its first turn waits for the routing, and fails if there is none.

const options: OpenOptions = {
  permissions: 'full',
  cwd: '/tmp',
  planMode: false,
  model: 'gpt-6.1-sol',
  effort: 'low',
};

/** Codex as it behaves while the routing is missing: account/read does what `routing` says, everything else answers. */
class CodexWithoutRouting extends FakeCodex {
  turns = 0;

  constructor(private readonly routing: () => Promise<never>) {
    super();
  }

  override request(method: string, params: JsonObject): Promise<any> {
    this.calls.push({ method, params });
    if (method === 'account/read') return this.routing();
    if (method !== 'turn/start') return Promise.resolve(this.result(method, params));
    const turn = { id: `turn-${++this.turns}`, status: 'inProgress' };
    this.notify('turn/started', { threadId: 'thread-1', turn });
    return Promise.resolve({ turn });
  }

  /** The running turn ends: with the error Codex gives after its retries, or answered. */
  endTurn(message?: string) {
    const error = message ? { message, codexErrorInfo: 'other', additionalDetails: null } : null;
    const turn = { id: `turn-${this.turns}`, status: message ? 'failed' : 'completed', error };
    this.notify('turn/completed', { threadId: 'thread-1', turn });
  }

  inputs(): [string, unknown][] {
    return this.calls
      .filter(({ method }) => method.startsWith('turn/'))
      .map(({ method, params }) => [method, (params.input as { text: string }[])[0]!.text]);
  }
}

for (const [name, message, routing] of [
  [
    'failed',
    'workspace routing discovery failed',
    () => Promise.reject(new RpcError(-32603, 'workspace routing discovery failed')),
  ],
  ['never came', 'workspace routing discovery timed out', () => new Promise<never>(() => {})],
] as const) {
  test(`routing that ${name}: the session opens, its turn ends with Codex's error, and the next input starts a turn`, async () => {
    const rpc = new CodexWithoutRouting(routing);
    const events: DriverEvent[] = [];
    const session = await new CodexDriver(() => '/codex', rpc.factory).create(options, (event) => events.push(event));
    expect(rpc.calls.some(({ method }) => method === 'account/read')).toBe(false);

    await session.send('first');
    rpc.notify('error', {
      threadId: 'thread-1',
      turnId: 'turn-1',
      willRetry: true,
      error: { message: 'Reconnecting... 2/5', additionalDetails: message },
    });
    // Codex is still trying: what comes now joins the same turn.
    await session.send('while it retries');
    rpc.endTurn(message);
    expect(events.at(-1)).toMatchObject({
      type: 'message',
      message: { method: 'turn/completed', params: { turn: { status: 'failed', error: { message } } } },
    });
    expect(events.some(({ type }) => type === 'exited')).toBe(false);
    expect(rpc.closes).toBe(0);

    await session.send('after the network is back');
    rpc.endTurn();
    expect(events.at(-1)).toMatchObject({ message: { params: { turn: { id: 'turn-2', status: 'completed' } } } });
    expect(rpc.inputs()).toEqual([
      ['turn/start', 'first'],
      ['turn/steer', 'while it retries'],
      ['turn/start', 'after the network is back'],
    ]);
    await session.stop();
    expect(rpc.closes).toBe(1);
  });
}

test('a session stopped while its first turn waits for the routing leaves no process behind', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-codex-routing-'));
  const codex = stubbornCodex(dir);
  try {
    const session = await codex.driver.create({ permissions: 'full', cwd: '/tmp', planMode: false }, () => {});
    await session.send('first');
    expect(readAgentProcesses(dir).groups.map((group) => group.record.pid)).toEqual([codex.pid()]);
    await session.stop();
    expect(() => process.kill(codex.pid(), 0)).toThrow();
    expect(readAgentProcesses(dir).groups).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
