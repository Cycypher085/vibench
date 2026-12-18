import { expect, it } from '@vibench/test-kit';
import { devices } from '../src/db/schema.ts';
import { fc } from './support/property.ts';
import { waitFor } from './support/harness.ts';
import { coordinatorProject, started } from './support/coordinator.ts';
import { attributeCommits } from '../src/domain/work-report/commits.ts';

const time = (s: number) => new Date(s * 1000).toISOString();
const report = {
  title: 'test',
  createdAt: time(0),
  endedAt: null,
  asOf: time(50),
  questions: [],
  artifacts: [],
  you: [],
  workers: [
    { name: 'builder', agent: 'claude', role: null, open: [], spans: [{ from: time(5), to: time(30), tasks: [1] }] },
  ],
  tasks: [{ n: 2, title: 'later', createdAt: time(3), moves: [], assigned: [{ worker: 'builder', at: time(12) }] }],
};
const commit = { commit: 'abcdef1234567', authoredAt: time(15), code: true, own: true, title: 'feature' };
const call = {
  session: 's',
  worker: 'builder',
  command: 'git -C repo commit -m test',
  output: '',
  start: 16000,
  end: 18000,
};
const other = { ...call, session: 'other', worker: null };
const named = { ...call, output: '[main abcdef1] feature' };
const known = { at: time(15), worker: 'builder', tasks: [1, 2], title: 'feature', code: true };
const unknown = { ...known, worker: null, tasks: [], title: null };

it('counts distinct matching sessions, resolves ties by output and deduplicates rewritten commits', () => {
  expect(attributeCommits(report, [commit, { ...commit, commit: 'other' }], [call, call])).toEqual({
    state: 'ready',
    commits: [known],
    elsewhere: 0,
  });
  expect(attributeCommits(report, [commit], [named, other])).toMatchObject({ commits: [known] });
  expect(attributeCommits(report, [commit], [call, other])).toMatchObject({ commits: [unknown] });
  expect(attributeCommits(report, [commit], [other])).toEqual({ state: 'ready', commits: [], elsewhere: 1 });
  expect(attributeCommits(report, [commit], [{ ...call, command: 'git status' }])).toMatchObject({
    commits: [unknown],
  });
  expect(attributeCommits(report, [{ ...commit, authoredAt: time(40) }], [])).toEqual({ state: 'none' });
});
it('uses the last assigned work when an identified Worker commits after handing back', () => {
  const later = { ...call, start: 40000, end: 41000 };
  expect(attributeCommits(report, [{ ...commit, authoredAt: time(40) }], [later])).toMatchObject({
    commits: [{ tasks: [1, 2] }],
  });
});

it('matches output evidence from either copy of a rewritten commit independent of branch order', () => {
  fc.assert(
    fc.property(fc.string(), fc.boolean(), (title, reverse) => {
      const rows = [
        { ...commit, title },
        { ...commit, title, commit: '999999999999' },
      ];
      expect(attributeCommits(report, reverse ? rows.reverse() : rows, [named, other])).toEqual({
        state: 'ready',
        commits: [{ ...known, title }],
        elsewhere: 0,
      });
    }),
  );
});

it('requires output evidence for a different author and never draws them as unknown', () => {
  const theirs = { ...commit, own: false };
  expect(attributeCommits(report, [theirs], [call])).toEqual({ state: 'none' });
  expect(attributeCommits(report, [theirs], [named])).toMatchObject({ commits: [known] });
});

it('rejects partial history, ignores deleted worktrees and leaves the offline report readable', async () => {
  const { server, dispatcher, host, project, user, coordinators } = await coordinatorProject();
  const id = await host.create(project.id, user);
  const path = '/api/coordinators/' + id;
  await server.api.post(path + '/messages', { text: 'go' });
  const sessionId = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, sessionId);
  await dispatcher.waitForCommand('session.send');
  for (const name of ['first', 'second'])
    expect(
      coordinators.callTool({ coordinatorId: id, sessionId }, 'open_worker', { name, message: 'go', cwd: '/' + name })
        .ok,
    ).toBe(true);
  const read = async () => (await server.api.get(path + '/work-report/commits')).body;
  let code = 'git_failed';
  dispatcher.on('repo.commits', ({ name, payload }) =>
    payload.path === '/second'
      ? { kind: 'result', name, ok: false, error: { code, message: 'failed' } }
      : { kind: 'result', name, ok: true, payload: { commits: [], more: 0 } },
  );
  expect(await read()).toMatchObject({ state: 'unavailable' });
  code = 'invalid_command';
  expect(await read()).toMatchObject({ state: 'unavailable', reason: expect.stringContaining('升级') });
  code = 'path_not_found';
  expect(await read()).toEqual({ state: 'none' });
  await dispatcher.close();
  await waitFor(async () => (await server.api.get('/api/devices')).body.devices[0].online === false, 'device offline');
  expect(await read()).toMatchObject({ state: 'unavailable', reason: expect.stringContaining('离线') });
  // An incompatible hello never reaches command dispatch.
  server.runtime.db
    .update(devices)
    .set({ upgradeSince: time(0), upgradeFrom: 'old' })
    .run();
  expect(await read()).toMatchObject({ state: 'unavailable', reason: expect.stringContaining('升级') });
  expect((await server.api.get(path + '/work-report')).status).toBe(200);
});
