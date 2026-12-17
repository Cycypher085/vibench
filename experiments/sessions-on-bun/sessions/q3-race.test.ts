// Q3's finding, without spending credits: the Dispatcher's FakeDriver emits `started` inside open(), as the
// SDK driver does. With the local runner handing each event to the package synchronously, the package sees
// the session running and sends the queued input before SessionManager.open has resumed from its await and
// set session.agent: session_not_found, input_failed. Over the network the round trip hides it.
// Run: bun test q3-race.test.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'bun:test';
import { FakeDriver } from '../../../apps/dispatcher/test/support/fake-driver.ts';
import { openDb } from './lib/db.ts';
import { DEVICE, hostOn, OWNER } from './lib/host.ts';
import { LocalRunner, type Delivery } from './lib/local-runner.ts';
import { EVIDENCE } from './lib/paths.ts';

const WORK = join(EVIDENCE, 'q3', 'work');
mkdirSync(WORK, { recursive: true });

async function firstInput(deliver: Delivery, sendBeforeStart: boolean) {
  const opened = await openDb('bun');
  const driver = new FakeDriver();
  const runner = new LocalRunner(DEVICE, [driver], { deliver });
  const h = hostOn(opened, runner);
  h.sessions.recoverAfterRestart();
  runner.attach(h.sessions);
  const id = opened.db.transaction((tx) =>
    h.sessions.open(tx, { owner: OWNER, deviceId: DEVICE, cwd: WORK, agent: 'claude', observeGit: false }),
  );
  if (sendBeforeStart) opened.db.transaction((tx) => h.sessions.send(tx, id, 'first'));
  await h.settle();
  if (!sendBeforeStart) {
    opened.db.transaction((tx) => h.sessions.send(tx, id, 'first'));
    await h.settle();
  }
  const result = {
    kinds: h.taken.map((event) => event.kind),
    sent: driver.sessions[0]?.sent ?? [],
    sendResults: runner.commands.filter((command) => command.name === 'send').map((command) => command.result),
  };
  h.sessions.close();
  opened.close();
  return result;
}

// What was observed (2026-12-07, Bun 1.4.2): sync and microtask lose the first input; one event-loop hop does not.
for (const deliver of ['sync', 'microtask'] as const)
  it(`${deliver}: an input queued with the open fails with session_not_found (the race)`, async () => {
    const result = await firstInput(deliver, true);
    console.log(deliver, JSON.stringify(result));
    expect(result.sent).toEqual([]);
    expect(result.kinds).toEqual(['started', 'input_failed']);
    expect(result.sendResults).toEqual([
      { ok: false, error: { code: 'session_not_found', message: expect.stringContaining('is not running') } },
    ]);
  });

it('macrotask: an input queued with the open reaches claude', async () => {
  const result = await firstInput('macrotask', true);
  console.log('macrotask', JSON.stringify(result));
  expect(result.sent).toEqual(['first']);
});

it('sync: an input sent after the start settled reaches claude (the race is only at the start)', async () => {
  const result = await firstInput('sync', false);
  expect(result.sent).toEqual(['first']);
});
