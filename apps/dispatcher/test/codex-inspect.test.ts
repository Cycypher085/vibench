import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentInspection } from '@vibench/protocol';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { RpcError } from '../src/agents/codex/transport.ts';
import { CommandError } from '../src/errors.ts';
import { readAgentProcesses } from '../src/orphans.ts';
import { FakeCodex } from './support/fake-codex.ts';
import {
  answerAll,
  anyOrder,
  anyOutcomes,
  broken,
  EMAIL,
  good,
  HeldCodex,
  tick,
  type Outcome,
  type Question,
} from './support/held-codex.ts';
import { fc } from './support/property.ts';
import { stubbornCodex } from './support/stubborn-codex.ts';

// Codex answers account/read only once it has fetched its workspace routing over the network: seconds, or an error.
// Only that answer has the plan, and only it knows that ChatGPT no longer takes the stored login. The rest is on the
// device, so an inspection goes by that, and what the network says later is for the next one.

const NEVER = 1_000_000;
const refusal = new RpcError(-32603, 'Your access token could not be refreshed. Please log out and sign in again.');
const signedOut: Outcome = { answer: { authMethod: null, authToken: null, requiresOpenaiAuth: true } };

/** One device: every inspection of its driver gets a Codex of its own, which has only account/read left to answer. */
function device(accountWaitMs = 0) {
  let outcomes = good;
  let rpc!: HeldCodex;
  const driver = new CodexDriver(
    () => '/codex',
    (...args) => (rpc = new HeldCodex(outcomes)).factory(...args),
    undefined,
    undefined,
    accountWaitMs,
  );
  return {
    driver,
    async inspect(answers: Partial<Record<Question, Outcome>> = {}) {
      outcomes = { ...good, ...answers };
      let settled: { value: AgentInspection } | { error: Error } | undefined;
      driver.inspect(new AbortController().signal).then(
        (value) => (settled = { value }),
        (error) => (settled = { error }),
      );
      await tick();
      const mine = rpc;
      const network = mine.held.find(({ method }) => method === 'account/read')!;
      for (const question of mine.held.splice(0)) if (question !== network) question.letGo();
      // A timer set after the inspection's own, for later: when it fires, a wait of 0 ms is over on any machine.
      await new Promise((resolve) => setTimeout(resolve, 5));
      await tick();
      return {
        rpc: mine,
        /** What the inspection has come to, or undefined while it waits. */
        found: () => settled,
        /** account/read is answered. */
        async network() {
          network.letGo();
          await tick();
        },
      };
    },
  };
}

const usable = { installed: true, authenticated: true, account: { label: EMAIL }, models: [{ id: 'gpt-6.1-sol' }] };
const withPlan = { ...usable, account: { label: EMAIL, plan: 'plus' } };
const notSignedIn = { installed: true, authenticated: false, error: { code: 'agent_not_authenticated' } };

for (const message of ['workspace routing discovery timed out', 'workspace routing discovery failed']) {
  test(`${message}: Codex is usable before and after that, and the login stays`, async () => {
    const check = await device().inspect({ 'account/read': { answer: new RpcError(-32603, message) } });
    expect(check.found()).toMatchObject({ value: usable });
    expect(check.found()).not.toHaveProperty('value.error');
    // Its process stays for the answer, and ends with it.
    expect(check.rpc.closes).toBe(0);
    await check.network();
    expect(check.rpc.closes).toBe(1);
    expect(check.found()).toMatchObject({ value: usable });
  });
}

test('what the network says after the answer is in the next inspection, which does not wait for it', async () => {
  const { inspect } = device();
  const first = await inspect();
  expect(first.found()).toEqual({ value: expect.objectContaining({ account: { label: EMAIL } }) });
  await first.network();
  expect((await inspect()).found()).toMatchObject({ value: withPlan });
});

test('with nothing known yet, an inspection waits a while for the network and goes by it', async () => {
  for (const [answers, expected] of [
    [{}, withPlan],
    [{ 'account/read': { answer: { account: null, requiresOpenaiAuth: true } } }, notSignedIn],
    [{ 'account/read': { answer: refusal } }, notSignedIn],
    [{ 'account/read': broken('account/read') }, usable],
  ] as const) {
    const check = await device(NEVER).inspect(answers);
    expect(check.found()).toBeUndefined();
    await check.network();
    expect(check.found()).toMatchObject({ value: expected });
    expect(check.rpc.closes).toBe(1);
  }
});

test('another login than the one the network spoke of is a new one', async () => {
  const { inspect } = device(NEVER);
  await (await inspect()).network();
  const sessions = [{ sessionId: 's1', email: 'new@example.test', isActive: true }];
  const other = await inspect({ 'accountSession/list': { answer: { activeSessionId: 's1', sessions } } });
  expect(other.found()).toBeUndefined();
});

for (const [how, answer] of [
  ['has no account', { account: null, requiresOpenaiAuth: true }],
  ['says to sign in again', refusal],
] as const) {
  test(`a stored login ChatGPT no longer takes (account/read ${how}) is reported once known, until it is taken again`, async () => {
    const { inspect } = device();
    // Nobody can know yet.
    const first = await inspect({ 'account/read': { answer } });
    expect(first.found()).toMatchObject({ value: usable });
    await first.network();

    // Now there is reason to doubt it: the network decides, however long it takes.
    const second = await inspect({ 'account/read': { answer } });
    expect(second.found()).toBeUndefined();
    await second.network();
    expect(second.found()).toMatchObject({ value: notSignedIn });

    // No word from the network is no reason to call it good.
    const third = await inspect({ 'account/read': broken('account/read') });
    await third.network();
    expect(third.found()).toMatchObject({ error: { message: broken('account/read').error } });

    // Signed in again, as the same account.
    const fourth = await inspect();
    await fourth.network();
    expect(fourth.found()).toMatchObject({ value: withPlan });
    expect((await inspect()).found()).toMatchObject({ value: withPlan });
  });
}

test('without a login on the device nobody waits for the network', async () => {
  const check = await device(NEVER).inspect({ getAuthStatus: signedOut });
  expect(check.found()).toMatchObject({ value: { ...notSignedIn, account: null } });
});

for (const [how, answer] of [
  ['does not know accountSession/list', new RpcError(-32600, 'Invalid request: unknown variant')],
  ['answers accountSession/list in a way nobody can read', { sessions: 'text' }],
] as const) {
  test(`a Codex that ${how} is asked as before: account/read decides`, async () => {
    const older = { 'accountSession/list': { answer } };
    const { inspect } = device();
    for (let i = 0; i < 2; i++) {
      const check = await inspect(older);
      expect(check.found()).toBeUndefined();
      await check.network();
      expect(check.found()).toMatchObject({ value: withPlan });
    }
    const failed = await inspect({ ...older, 'account/read': broken('account/read') });
    await failed.network();
    expect(failed.found()).toMatchObject({ error: { message: broken('account/read').error } });
  });
}

test('closing the driver ends an inspection whose process still waits for the network', async () => {
  const { driver, inspect } = device();
  const check = await inspect();
  expect(check.rpc.closes).toBe(0);
  await driver.close();
  expect(check.rpc.closes).toBe(1);
});

test('its questions go out together; its answer and its error do not depend on the order of theirs', async () => {
  await fc.assert(
    fc.asyncProperty(anyOutcomes, anyOrder, fc.integer({ min: 1, max: 3 }), async (outcomes, picks, pages) => {
      const rpc = new HeldCodex(outcomes, pages);
      const driver = new CodexDriver(() => '/codex', rpc.factory, undefined, undefined, NEVER);
      const run = driver.inspect(new AbortController().signal);
      await tick();
      expect(rpc.asked().sort()).toEqual(['account/read', 'accountSession/list', 'getAuthStatus', 'model/list']);
      const { value, error } = await answerAll(rpc, run, picks);
      const SIGNED_OUT = 'Run codex login on the device';
      const { getAuthStatus: login, 'accountSession/list': sessions, 'account/read': account } = outcomes;
      const models = outcomes['model/list'];
      // Whose login it is cannot be told without it, so account/read decides.
      const older = sessions.error !== undefined;
      const hasLogin = login.error !== SIGNED_OUT;
      const failures = [
        hasLogin && login.error,
        // Only what cannot be read fails an inspection: which model a session would take is not its question.
        (models.answer instanceof Error || (models.answer as { data: unknown }).data === null) && models.error,
        // A refusal to answer says nothing of the login; an answer nobody can read does fail it.
        hasLogin && account.error !== SIGNED_OUT && (older || !(account.answer instanceof Error)) && account.error,
      ];
      expect(error?.message).toBe(failures.find(Boolean) || undefined);
      if (value) {
        const authenticated = hasLogin && account.error !== SIGNED_OUT;
        expect(value.models).toHaveLength(pages);
        expect(value.authenticated).toBe(authenticated);
        expect(value.error?.code).toBe(authenticated ? undefined : 'agent_not_authenticated');
      }
      expect(rpc.closes).toBe(1);
    }),
  );
});

test('an inspection does not wait for its process to end; closing the driver does', async () => {
  const rpc = new FakeCodex();
  const ended = Promise.withResolvers<void>();
  rpc.close = () => (rpc.closes++, ended.promise);
  const driver = new CodexDriver(() => '/codex', rpc.factory);
  expect(await driver.inspect(new AbortController().signal)).toMatchObject({ installed: true, authenticated: true });
  let closed = false;
  const closing = driver.close().then(() => (closed = true));
  await tick();
  expect(closed).toBe(false);
  ended.resolve();
  await closing;
  // Nothing is left to end.
  const before = rpc.closes;
  await driver.close();
  expect(rpc.closes).toBe(before);
});

test('a process whose end was not confirmed keeps the answer, and is ended again when the driver closes', async () => {
  const rpc = new FakeCodex();
  let refusals = 2;
  rpc.close = async () => {
    rpc.closes++;
    if (refusals-- > 0) throw new CommandError('agent_timeout', 'Codex process did not exit; PID ownership retained');
  };
  const driver = new CodexDriver(() => '/codex', rpc.factory);
  expect(await driver.inspect(new AbortController().signal)).toMatchObject({ authenticated: true });
  await tick();
  expect(await driver.close().catch((error) => error)).toMatchObject({ code: 'agent_timeout' });
  await driver.close();
  expect(rpc.closes).toBe(3);
});

test('a real process that never answers account/read and ignores SIGTERM: closing the driver leaves nothing behind', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-codex-inspect-'));
  const codex = stubbornCodex(dir);
  try {
    expect(await codex.driver.inspect(new AbortController().signal)).toMatchObject({ authenticated: true });
    expect(process.kill(codex.pid(), 0)).toBe(true);
    expect(readAgentProcesses(dir).groups.map((group) => group.record.pid)).toEqual([codex.pid()]);
    await codex.driver.close();
    expect(() => process.kill(codex.pid(), 0)).toThrow();
    expect(readAgentProcesses(dir).groups).toEqual([]);
  } finally {
    await codex.driver.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
