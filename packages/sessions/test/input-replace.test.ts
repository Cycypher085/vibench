import { expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import type { SessionsApi } from '../src/index.ts';
import { DEVICE, openSession, rig } from './support/host.ts';
import { ProxyWorld } from './support/proxy.ts';

// replaceInput: the words of an input that nobody was given yet are replaced; once it has gone they stay as they
// are, and the caller is told. The package and the server's proxy each hold the inputs that wait in their own way,
// so every case runs on both and must end the same.

interface Side {
  sessions(): SessionsApi;
  open(): string;
  /** In a transaction of its own, as the callers do. */
  replace(sessionId: string, inputId: string, text: string): boolean;
  send(sessionId: string, text: string): string;
  /** What the Agent was given, in order. */
  given(sessionId: string): string[];
  started(sessionId: string): void;
  offline(): void;
  online(): void;
  settle(): Promise<void>;
}

async function direct(): Promise<Side> {
  const r = await rig();
  return {
    sessions: () => r.sessions,
    open: () => openSession(r, { observeGit: false }),
    replace: (sessionId, inputId, text) =>
      r.db.transaction((tx) => r.sessions.replaceInput(tx, sessionId, inputId, text)),
    send: (sessionId, text) => r.db.transaction((tx) => r.sessions.send(tx, sessionId, text)),
    given: (sessionId) => r.runner.of('send', sessionId).map((command) => (command.payload as { text: string }).text),
    started: (sessionId) => void r.runner.device(DEVICE).emitAll(sessionId, [claude.started()]),
    offline: () => r.runner.device(DEVICE).disconnect(),
    online: () => void r.runner.device(DEVICE).connect(r.sessions),
    settle: async () => {
      for (let i = 0; i < 3; i++) await r.settle();
    },
  };
}

async function proxied(): Promise<Side> {
  const w = await ProxyWorld.create();
  w.connect();
  await w.settle();
  return {
    sessions: () => w.proxy,
    open: () => w.open(),
    replace: (sessionId, inputId, text) =>
      w.server.db.transaction((tx) => w.proxy.replaceInput(tx, sessionId, inputId, text)),
    send: (sessionId, text) => w.send(sessionId, text),
    given: (sessionId) =>
      w.device.runner.of('send', sessionId).map((command) => (command.payload as { text: string }).text),
    started: (sessionId) => w.started(sessionId),
    offline: () => w.disconnect(),
    online: () => w.connect(),
    settle: () => w.settle(),
  };
}

for (const [name, make] of [
  ['the package', direct],
  ['the proxy', proxied],
] as const) {
  it(`${name}: an input that waits for the device goes with the new words, in its place`, async () => {
    const side = await make();
    const id = side.open();
    await side.settle();
    side.started(id);
    await side.settle();
    side.offline();
    const one = side.send(id, 'one');
    const two = side.send(id, 'two');
    await side.settle();
    expect(side.replace(id, one, 'one\n\nand a fact')).toBe(true);
    expect(side.sessions().inputText(id, one)).toBe('one\n\nand a fact');
    expect(side.sessions().input(id, one)).toMatchObject({ inputId: one, delivery: 'queued' });
    side.online();
    await side.settle();
    expect(side.given(id)).toEqual(['one\n\nand a fact', 'two']);
    expect(side.sessions().inputText(id, two)).toBe('two');
  });

  it(`${name}: one that has gone keeps its words, and one nobody knows is none`, async () => {
    const side = await make();
    const id = side.open();
    await side.settle();
    side.started(id);
    const one = side.send(id, 'one');
    await side.settle();
    expect(side.given(id)).toEqual(['one']);
    expect(side.replace(id, one, 'other')).toBe(false);
    side.offline();
    expect(side.replace(id, one, 'other')).toBe(false);
    expect(side.sessions().inputText(id, one)).toBe('one');
    expect(side.replace(id, 'no-such-input', 'other')).toBe(false);
    expect(side.replace('no-such-session', one, 'other')).toBe(false);
  });
}
