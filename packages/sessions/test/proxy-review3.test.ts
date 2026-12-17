import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from '@vibench/test-kit';
import { cliCredentialOf } from '../src/credential.ts';
import { SessionsError } from '../src/host.ts';
import { asReplicaSessions, asReplicaSync } from '../src/remote/schema.ts';
import { asSessions } from '../src/schema.ts';
import { claude } from '../src/testing.ts';
import type { AutoInput } from '../src/types.ts';
import { copyOf, DEVICE, OWNER, ProxyWorld, removeCopies, SECRET } from './support/proxy.ts';

// The review rl-p6-rev3's findings on the proxy, one repro each (kb/reviews/2026-12-10-rl-p6-rev3.md; the
// scripts were tmp/2026-12-07-runtime-layering/rl-p6-rev3/repro.ts).

afterAll(removeCopies);

async function world(): Promise<ProxyWorld> {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  return w;
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof SessionsError) return error.code;
    throw error;
  }
  return undefined;
}

describe('B1: the command line credential goes with sessions.open', () => {
  it('a session with launch.cliEnv opened through the proxy starts, with the credential the server checks', async () => {
    const w = await world();
    const id = w.server.db.transaction((tx) =>
      w.proxy.open(tx, { owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude', launch: { cliEnv: true } }),
    );
    await w.settle();
    const open = w.commandRows(id).find((command) => command.kind === 'open')!;
    expect(open.payload.cliCredential).toBe(cliCredentialOf(SECRET, id));
    expect(w.device.runner.of('start', id)).toHaveLength(1);
    expect(w.proxy.get(id)).toMatchObject({ dead: false, error: null });
  });

  it('a session without cliEnv: no command line credential goes', async () => {
    const w = await world();
    const id = w.open();
    expect(w.commandRows(id).find((command) => command.kind === 'open')!.payload).not.toHaveProperty('cliCredential');
  });
});

describe('B3: send and interrupt stop at the entry as the new commands do', () => {
  it('a session from before phase 5 not marked dead: send throws session_dead, nothing is sent, interrupt is not_running', async () => {
    const w = await world();
    const id = w.open();
    await w.settle();
    w.server.db.update(asReplicaSync).set({ origin: 'legacy' }).where(eq(asReplicaSync.sessionId, id)).run();
    w.server.db
      .update(asReplicaSessions)
      .set({ dead: false, status: 'running' })
      .where(eq(asReplicaSessions.id, id))
      .run();
    const rows = w.commandRows(id).length;
    expect(codeOf(() => w.send(id, 'hello'))).toBe('session_dead');
    expect(w.server.db.transaction((tx) => w.proxy.interrupt(tx, id))).toBe('not_running');
    expect(w.commandRows(id)).toHaveLength(rows);
    expect(w.proxy.get(id)?.dead).toBe(true);
  });

  it('a send the device answers session_not_found for a session the proxy cannot mark lost fails, it is not sent again', async () => {
    const w = await world();
    const id = w.open();
    await w.settle();
    w.started(id);
    await w.settle();
    w.disconnect();
    const input = w.send(id, 'on its way');
    // Meanwhile the session became one the proxy does not mark lost (as a migration would leave it).
    w.server.db.update(asReplicaSync).set({ origin: 'legacy' }).where(eq(asReplicaSync.sessionId, id)).run();
    let sent = 0;
    w.answerWith = (name) => {
      if (name !== 'sessions.send') return undefined;
      sent += 1;
      // A way out of the loop for the run that shows it: the device goes away.
      if (sent > 5) w.disconnect();
      return { ok: false, error: { code: 'session_not_found', message: 'none' } };
    };
    w.connect();
    await w.settle(50);
    expect(sent).toBe(1);
    expect(w.commandRows(id).find((command) => command.key === input)).toMatchObject({
      state: 'failed',
      error: { code: 'device_store_lost' },
    });
  });

  it('dead on the device, its store gone back to the session alive: still dead, send and interrupt stopped', async () => {
    const w = await world();
    const id = w.open();
    await w.settle();
    w.started(id);
    w.emit(id, claude.turn({ reply: 'ready' }));
    await w.tick(5_000);
    w.store.db.update(asSessions).set({ dead: true, status: 'ended' }).where(eq(asSessions.id, id)).run();
    w.device.tick();
    await w.settle();
    w.store.db.update(asSessions).set({ dead: false, status: 'running' }).where(eq(asSessions.id, id)).run();
    w.device.tick();
    await w.settle();
    expect(w.syncRow(id)?.dead).toBe(true);
    expect(w.proxy.get(id)?.dead).toBe(true);
    const rows = w.commandRows(id).length;
    expect(codeOf(() => w.send(id, 'revive'))).toBe('session_dead');
    expect(w.server.db.transaction((tx) => w.proxy.interrupt(tx, id))).toBe('not_running');
    expect(w.commandRows(id)).toHaveLength(rows);
  });
});

describe('B4: autoInput is part of the policy the server asked for (I34)', () => {
  const autoInput: AutoInput = {
    resume: { text: 'continue', textWithLost: 'continue {count}', origin: 'auto' },
    continue: { text: 'quota', origin: 'auto' },
  };

  it('cleared by configure, the store gone back to before it: asked for again, the device has none', async () => {
    const w = await world();
    const id = w.server.db.transaction((tx) =>
      w.proxy.open(tx, { owner: OWNER, deviceId: DEVICE, cwd: '/tmp/work', agent: 'claude', autoInput }),
    );
    await w.settle();
    w.started(id);
    await w.settle();
    expect(w.syncRow(id)?.policy).toMatchObject({ autoInput });
    const store = copyOf(w.store);
    w.server.db.transaction((tx) => w.proxy.configure(tx, id, { autoInput: null }));
    await w.settle();
    expect(w.syncRow(id)?.policy).toMatchObject({ autoInput: null });
    w.restartDevice(store);
    await w.tick(1_000);
    const configures = w.commandRows(id).filter((command) => command.kind === 'configure');
    expect(configures).toHaveLength(2);
    expect(configures.at(-1)!.payload.policy).toMatchObject({ autoInput: null });
    const onDevice = w.store.db
      .select({ autoInput: asSessions.autoInput })
      .from(asSessions)
      .where(eq(asSessions.id, id))
      .get();
    expect(onDevice?.autoInput).toBeNull();
  });
});
