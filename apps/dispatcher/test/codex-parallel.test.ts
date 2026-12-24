import { expect, test } from 'bun:test';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import type { OpenOptions } from '../src/agents/interface.ts';
import {
  answerAll,
  anyOrder,
  anyOutcomes,
  good,
  HeldCodex,
  MODEL,
  QUESTIONS,
  tick,
  type Question,
} from './support/held-codex.ts';
import { fc } from './support/property.ts';

// What Codex is asked before a thread opens goes out together: the answers come in any order, and the checks and
// the error of several failures are those of asking one after another (login, model and effort, plan mode, config).

const options: OpenOptions = {
  permissions: 'full',
  cwd: '/tmp',
  planMode: true,
  model: MODEL,
  effort: 'low',
  mcpStrict: true,
};
test('an open asks its four questions together, and for the thread only after the last answer', async () => {
  const rpc = new HeldCodex(good);
  const opening = new CodexDriver(() => '/codex', rpc.factory).create(options, () => {});
  await tick();
  expect(rpc.asked().sort()).toEqual([...QUESTIONS].sort());
  while (rpc.held.length) {
    expect(rpc.threads()).toEqual([]);
    rpc.held.pop()!.letGo();
    await tick();
  }
  expect(rpc.threads()).toEqual(['thread/start']);
  await (await opening).stop();
});

test('any order of answers and any failures: the thread comes after every check, the error is the first in order', async () => {
  await fc.assert(
    fc.asyncProperty(
      anyOutcomes,
      anyOrder,
      fc.record({ planMode: fc.boolean(), model: fc.boolean(), mcpStrict: fc.boolean(), resume: fc.boolean() }),
      fc.integer({ min: 1, max: 3 }),
      async (outcomes, picks, chosen, pages) => {
        const rpc = new HeldCodex(outcomes, pages);
        const driver = new CodexDriver(() => '/codex', rpc.factory);
        const open: OpenOptions = {
          ...options,
          planMode: chosen.planMode,
          mcpStrict: chosen.mcpStrict,
          ...(chosen.model ? {} : { model: undefined, effort: undefined }),
        };
        const needed: Record<Question, boolean> = {
          getAuthStatus: true,
          'accountSession/list': false,
          'account/read': false,
          'model/list': chosen.model,
          'collaborationMode/list': chosen.planMode,
          'config/read': chosen.mcpStrict,
        };
        const expected = QUESTIONS.filter((method) => needed[method]).find((method) => outcomes[method].error);
        const run = chosen.resume
          ? driver.resume({ agent: 'codex', agentSessionId: 'old' }, open, () => {})
          : driver.create(open, () => {});
        const { value, error } = await answerAll(rpc, run, picks);
        expect(error?.message).toBe(expected && outcomes[expected].error);
        expect(rpc.threads()).toEqual(expected ? [] : [chosen.resume ? 'thread/resume' : 'thread/start']);
        if (!expected) expect(rpc.openAtThread).toBe(0);
        for (const method of Object.keys(needed) as Question[])
          if (!needed[method]) expect(rpc.calls.some((c) => c.method === method)).toBe(false);
        await value?.stop();
        expect(rpc.closes).toBe(1);
      },
    ),
  );
});

test('the deadline of the open cancels every question that is out', async () => {
  for (const [answered, reported] of [
    [[], 'getAuthStatus'],
    [['getAuthStatus'], 'model/list'],
    [['getAuthStatus', 'model/list'], 'collaborationMode/list'],
  ] as const) {
    const rpc = new HeldCodex(good);
    const deadline = new AbortController();
    const driver = new CodexDriver(() => '/codex', rpc.factory);
    const opening = driver.create({ ...options, signal: deadline.signal }, () => {}).catch((error) => error);
    await tick();
    for (const method of answered) rpc.held.find((question) => question.method === method)!.letGo();
    await tick();
    expect(rpc.held.every((question) => question.signal === deadline.signal)).toBe(true);
    deadline.abort();
    expect(await opening).toMatchObject({ code: 'agent_timeout', message: `Codex ${reported} cancelled` });
    expect(rpc.threads()).toEqual([]);
  }
});
