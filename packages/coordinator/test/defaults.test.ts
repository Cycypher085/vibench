import { describe, expect, it } from '@vibench/test-kit';
import { FakeDeviceFiles } from './support/files.ts';
import type { RoleDefaults } from '../src/types.ts';
import { crdWorkers } from '../src/schema.ts';
import { fc } from './support/property.ts';
import { type Seam, seam } from './support/world.ts';

// Replacing a coordinator's Agent, Model and Effort snapshot
// (kb/plans/2026-12-04-coordinator-questions-and-models/model-picker.md): a role follows `default`, the
// Worker, by having no key; a change reaches only the Workers opened and the Router sessions started after it.

const sonnet = { agent: 'claude', model: 'claude-sonnet-5-5', effort: null } as const;
const opus = { agent: 'claude', model: 'claude-opus-5-5', effort: 'xhigh' } as const;
const haiku = { agent: 'claude', model: 'claude-haiku-5-5', effort: 'high' } as const;
const codex = { agent: 'codex', model: 'gpt-6.1-sol', effort: 'high' } as const;

const ROLES = ['advisor', 'design', 'plan', 'execute', 'review', 'verify'] as const;
const initial: RoleDefaults = { router: sonnet, default: sonnet };

async function world() {
  const files = new FakeDeviceFiles();
  const w = await seam({ deviceFiles: files, deviceHome: '/test' });
  w.host.agentCatalog = () => ({
    claude: { [sonnet.model]: [], [opus.model]: ['xhigh'], [haiku.model]: ['high'] },
    codex: { [codex.model]: ['high'] },
  });
  const list = (c: RoleDefaults[string]) => [[c.agent, c.model, c.effort].filter(Boolean).join('/')];
  return Object.assign(w, {
    async replace(id: string, next: RoleDefaults) {
      files.write(
        '/test/.agents/coordinator.yaml',
        JSON.stringify({
          router: { models: list(next.router) },
          worker: { models: list(next.default) },
          roles: ROLES.map((name) => ({ name, description: name, models: next[name] ? list(next[name]) : undefined })),
        }),
      );
      await w.coordinators.reloadPreference(id);
    },
  });
}
async function processing() {
  const w = await world();
  const id = w.create({ defaults: initial });
  w.say(id, 'hello');
  await w.settle();
  await w.started(id);
  return { w, id };
}

const rows = (w: Seam, id: string) =>
  w.db
    .select()
    .from(crdWorkers)
    .all()
    .filter((row) => row.coordinatorId === id)
    .map(({ name, agent, model, effort }) => ({ name, agent, model, effort }));

describe('the snapshot', () => {
  it('reads back what was set, and a role without a key has none, for any snapshot', async () => {
    const w = await world();
    const choice = fc.constantFrom(sonnet, opus, haiku, codex);
    const snapshot = fc.record({
      router: fc.constantFrom(sonnet, opus, haiku),
      default: choice,
      roles: fc.dictionary(fc.constantFrom(...ROLES), choice),
    });
    await fc.assert(
      fc.asyncProperty(snapshot, snapshot, async (before, after) => {
        const id = w.create({ defaults: { router: before.router, default: before.default, ...before.roles } });
        const next: RoleDefaults = { router: after.router, default: after.default, ...after.roles };
        await w.replace(id, next);
        const stored = w.coordinator(id).defaults;
        expect(stored).toEqual(next);
        expect(Object.keys(stored).sort()).toEqual(Object.keys(next).sort());
      }),
      { seed: 3717, numRuns: 100 },
    );
  });

  it('opens a Worker with its role’s own choice, and with the Worker’s when the role has no key', async () => {
    const { w, id } = await processing();
    await w.replace(id, { router: sonnet, default: opus, verify: haiku });
    expect(w.call(id, 'open_worker', { name: 'plain', message: 'go' }).ok).toBe(true);
    expect(w.call(id, 'open_worker', { name: 'builder', role: 'execute', message: 'go' }).ok).toBe(true);
    expect(w.call(id, 'open_worker', { name: 'checker', role: 'verify', message: 'go' }).ok).toBe(true);
    expect(rows(w, id)).toEqual([
      { name: 'plain', ...opus },
      { name: 'builder', ...opus },
      { name: 'checker', ...haiku },
    ]);
  });

  it('leaves the Workers already opened as they are; the ones opened after take the new choice', async () => {
    const { w, id } = await processing();
    expect(w.call(id, 'open_worker', { name: 'early', message: 'go' }).ok).toBe(true);
    await w.replace(id, { router: sonnet, default: opus });
    expect(w.call(id, 'open_worker', { name: 'late', message: 'go' }).ok).toBe(true);
    expect(rows(w, id)).toEqual([
      { name: 'early', ...sonnet },
      { name: 'late', ...opus },
    ]);
  });

  it('keeps the current Router session; the next one starts with the new choice', async () => {
    const { w, id } = await processing();
    const first = w.current(id);
    const startedWith = (sessionId: string) => w.runner.of('start', sessionId).map((command) => command.payload);
    await w.replace(id, { router: opus, default: sonnet });
    expect(startedWith(first)).toMatchObject([{ model: sonnet.model }]);
    expect(w.current(id)).toBe(first);
    w.device.fail(first, 1);
    await w.settle();
    w.retry(id);
    await w.settle();
    expect(w.current(id)).not.toBe(first);
    expect(startedWith(w.current(id))).toMatchObject([{ model: opus.model, effort: opus.effort }]);
    expect(startedWith(first)).toHaveLength(1);
  });

  it('tells the listeners of the change', async () => {
    const w = await world();
    const id = w.create({ defaults: initial });
    await w.settle();
    const told: string[] = [];
    w.coordinators.onChange((changed) => told.push(changed));
    await w.replace(id, { router: sonnet, default: opus });
    await w.settle();
    expect(told).toEqual([id]);
  });
});

describe('what is refused', () => {
  const bad = [
    ['an unsupported Router', { router: { ...codex, agent: 'unknown' }, default: sonnet }],
    ['no Router', { default: sonnet }],
    ['no Worker', { router: sonnet }],
    ['a role without an Agent', { router: sonnet, default: sonnet, verify: { model: 'x', effort: null } }],
  ] as const;

  it.each(bad)('%s, when creating legacy rows, writing nothing', async (_name, defaults) => {
    const w = await world();
    const input = defaults as unknown as RoleDefaults;
    const invalid = expect.objectContaining({ code: 'invalid_defaults' });
    expect(() => w.create({ defaults: input })).toThrow(invalid);
    expect(w.coordinators.list()).toEqual([]);
  });

  it('an ended coordinator and an unknown one', async () => {
    const w = await world();
    const id = w.create({ defaults: initial });
    w.coordinators.end(id);
    await expect(w.coordinators.reloadPreference(id)).rejects.toMatchObject({ code: 'ended' });
    expect(w.coordinator(id).defaults).toEqual(initial);
    await expect(w.coordinators.reloadPreference('crd_404')).rejects.toMatchObject({ code: 'not_found' });
  });
});
