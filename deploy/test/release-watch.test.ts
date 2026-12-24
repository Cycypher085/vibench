// pnpm release watch (deploy/release/watch.ts): which jobs of a run may be started again. The records are GitHub's of
// 2026-12-22, from runs in which it found no machine, a check failed, somebody cancelled or the tag got another commit.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { most, stateOf, watch, type Job, type Run } from '../release/watch.ts';
import { releaseCli } from './public-release-fixture.ts';
import { scratch, write } from './release-fixture.ts';

const NO_MACHINE = 'The job was not acquired by Runner of type hosted even after multiple attempts';
const BUSY =
  'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times. For more information, see https://github.com/actions/runner-images/issues/14238.';
const BY_HAND = 'The run was canceled by @reorx.';
const SUPERSEDED = 'Canceling since a higher priority waiting request for release-refs/tags/v1.1.0-release exists';
const EXIT = 'Process completed with exit code 1.';

const job = (name: string, conclusion: string | null = 'success', ...notes: string[]): Job => ({
  id: 1,
  name,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  html_url: 'https://github.com/jobs/' + name.replaceAll(' ', '-'),
  started_at: '2026-12-22T14:07:58Z',
  notes,
});
const noMachine = (name: string) => job(name, 'cancelled', NO_MACHINE, BUSY);
const waiting = (name: string): Job => ({ ...job(name, null), status: 'waiting' });
const ended = (conclusion: string, ...jobs: Job[]): Run => ({
  id: 70,
  attempt: 1,
  status: 'completed',
  conclusion,
  url: 'https://github.com/runs/70',
  jobs: [job('plan'), ...jobs],
});
const going = (...jobs: Job[]): Run => ({ ...ended('', ...jobs), status: 'in_progress', conclusion: null });
/** What it is, and which jobs it is about. */
const judged = (run: Run) => {
  const state = stateOf(run);
  return [state.now, ...('jobs' in state ? state.jobs.map((each) => each.name) : [])];
};

test('only what GitHub found no machine for is started again', () => {
  const sqlite = job('macOS 15 SQLite (others)', 'failure', 'Invalid SSH public key', EXIT);
  // 51077796846, attempts 1 and 3, and the last one.
  assert.deepEqual(judged(ended('failure', noMachine('compile'), sqlite, job('sign', 'skipped'))), [
    'no machine',
    'compile',
  ]);
  assert.deepEqual(judged(ended('failure', noMachine('candidate'), noMachine('accept (macos-26)'), sqlite)), [
    'no machine',
    'candidate',
    'accept (macos-26)',
  ]);
  assert.deepEqual(judged(ended('success', sqlite, job('publish'))), ['finished']);
  // 51072664908: a check failed next to it.
  const failed = job('hosted e2e', 'failure', EXIT);
  assert.deepEqual(judged(ended('failure', noMachine('compile'), failed, sqlite)), ['failed', 'hosted e2e']);
  // 51068431638: next to it one that the next push took away, and jobs that never came to a machine for that.
  assert.deepEqual(
    judged(ended('cancelled', noMachine('hosted e2e'), job('accept (macos-26)', 'cancelled', SUPERSEDED, BUSY))),
    ['failed', 'accept (macos-26)'],
  );
  assert.deepEqual(judged(ended('cancelled', noMachine('hosted e2e'), job('draft', 'cancelled'))), ['failed', 'draft']);
  // 51077552037: cancelled by hand while it waited for a machine too.
  assert.deepEqual(judged(ended('cancelled', job('compile', 'cancelled', BY_HAND, BUSY))), ['failed', 'compile']);
  assert.deepEqual(judged(ended('cancelled', noMachine('compile'))), ['failed'], 'the run itself was cancelled');
  assert.deepEqual(judged(ended('startup_failure')), ['failed']);
});

test('no mix of jobs hides one that failed or was cancelled for another reason', () => {
  const kinds: [string, Job][] = [
    ['fine', job('a')],
    ['fine', job('b', 'skipped')],
    ['fine', job('macOS 15 SQLite (server)', 'failure', EXIT)],
    ['no machine', noMachine('c')],
    ['bad', job('d', 'failure', EXIT)],
    ['bad', job('e', 'failure', NO_MACHINE)],
    ['bad', job('f', 'timed_out')],
    ['bad', job('g', 'cancelled')],
    ['bad', job('h', 'cancelled', 'The job has exceeded the maximum execution time of 20m0s', BUSY)],
  ];
  for (const x of kinds)
    for (const y of kinds)
      for (const z of kinds) {
        const of = [x, y, z].map(([kind]) => kind);
        const { now } = stateOf(ended('failure', x[1], y[1], z[1]));
        assert.equal(now === 'no machine', of.includes('no machine') && !of.includes('bad'), of.join());
        assert.ok(now === 'no machine' || now === 'failed');
      }
});

test('a run that goes on: a failure stops the watch at once, a cancelled job when the run is over', () => {
  assert.deepEqual(judged(going(noMachine('compile'), job('hosted e2e', null))), ['running']);
  assert.deepEqual(judged(going(noMachine('compile'), job('typecheck', 'failure', EXIT), job('hosted e2e', null))), [
    'failed',
    'typecheck',
  ]);
  const sqlite = job('macOS 15 SQLite (others)', null);
  assert.deepEqual(judged({ ...going(sqlite, waiting('publish')), status: 'waiting' }), ['approval']);
  assert.deepEqual(judged({ ...going(job('hosted e2e', null)), status: 'queued' }), ['running']);
});

test('gives up after so many reruns, and is told so', () => {
  let attempt = 1;
  const steps = {
    find: () => 70,
    read: () => ({ ...ended('failure', noMachine('compile')), attempt }),
    earlier: () => [],
    rerun: () => void attempt++,
    pause: () => assert.fail('nothing to wait for'),
  };
  assert.throws(() => watch('1.1.0', steps), new RegExp(`重跑了 ${most} 次[^]*compile`));
  assert.equal(attempt, 1 + most);
});

/** `gh` for run 70 of the tag v1.1.0: one attempt after another as in `attempts`, each `gh run rerun` the next. */
function github(t: { after(fn: () => void): void }, attempts: Run[]) {
  const cwd = scratch(t, 'release-watch-');
  const put = (name: string, value: unknown) => write(cwd, name, JSON.stringify(value));
  const tag = { ref: 'refs/tags/v1.1.0', object: { sha: 'c'.repeat(40) } };
  put('refs', [tag]);
  const of = (head_branch: string, id: number) => ({ id, head_branch });
  put('runs', { workflow_runs: [of('master', 71), of('v1.1.0', 70), of('v1.1.0', 69)] });
  for (const [index, run] of attempts.entries()) {
    const n = index + 1;
    const facts = { path: '.github/workflows/release.yml', html_url: run.url };
    put('run-' + n, { ...facts, id: 70, run_attempt: n, status: run.status, conclusion: run.conclusion });
    const jobs = run.jobs.map(({ notes, ...rest }, i) => ({ ...rest, id: n * 100 + i, started_at: `at ${n} ${i}` }));
    put('jobs-' + n, { jobs });
    for (const [i, { notes }] of run.jobs.entries())
      put(
        `notes-${n * 100 + i}`,
        notes.map((message) => ({
          annotation_level: message === BUSY ? 'notice' : run.jobs[i]!.conclusion === 'success' ? 'warning' : 'failure',
          message,
        })),
      );
  }
  writeFileSync(join(cwd, 'attempt'), '1');
  write(cwd, 'bin/sleep', '#!/bin/sh\n', 0o755);
  write(
    cwd,
    'bin/gh',
    `#!/bin/sh
echo "$*" >> calls
now=$(cat attempt)
case "$*" in
 'api repos/reorx/vibench/git/matching-refs/tags/v1.1.0') cat refs;;
 "api repos/reorx/vibench/actions/workflows/release.yml/runs?event=push&head_sha=${tag.object.sha}&per_page=100") cat runs;;
 'api repos/reorx/vibench/actions/runs/70') cat run-$now;;
 'api repos/reorx/vibench/actions/runs/70/jobs?per_page=100') cat jobs-$now;;
 'api repos/reorx/vibench/actions/runs/70/attempts/'*) n=\${2##*/attempts/}; cat jobs-\${n%%/*};;
 'api repos/reorx/vibench/check-runs/'*/annotations) n=\${2##*check-runs/}; cat notes-\${n%%/*};;
 'run rerun 70 --repo reorx/vibench --failed') echo $((now + 1)) > attempt;;
 *) exit 9;;
esac
`,
    0o755,
  );
  const run = (target: string) => {
    const env = { HOME: cwd, PATH: join(cwd, 'bin') + ':/usr/bin:/bin' };
    return spawnSync(process.execPath, [releaseCli, 'watch', target], { cwd, env, encoding: 'utf8' });
  };
  const calls = () => (existsSync(join(cwd, 'calls')) ? readFileSync(join(cwd, 'calls'), 'utf8').split('\n') : []);
  return { run, reruns: () => calls().filter((call) => call.startsWith('run rerun')).length };
}

test('the command: starts the run again until it waits for the approval, and keeps an earlier failure in sight', (t) => {
  const f = github(t, [
    ended('failure', noMachine('compile'), job('macOS 15 SQLite (server)', 'failure', EXIT)),
    ended('failure', job('compile'), noMachine('candidate'), job('macOS 15 SQLite (server)')),
    { ...going(job('candidate'), job('macOS 15 SQLite (server)'), waiting('publish')), status: 'waiting' },
  ]);
  const { status, stdout, stderr } = f.run('1.1.0');
  assert.equal(status, 0, stderr);
  assert.deepEqual(JSON.parse(stdout), { run: 70, state: 'approval', reruns: 2, url: 'https://github.com/runs/70' });
  assert.equal(f.reruns(), 2);
  assert.match(stderr, /第 1 次[^\n]*没分到机器[^\n]*compile\n[^]*第 2 次[^\n]*没分到机器[^\n]*candidate\n/);
  assert.match(stderr, /等用户批准[^]*https:\/\/github\.com\/runs\/70/);
  // The page the approver reads has only the last result of each job.
  assert.match(stderr, /第 1 次运行 macOS 15 SQLite \(server\)[^\n]*https:/);
});

test('the command: a version without the programs for an Intel Mac stops nothing, and that is said with the reason', (t) => {
  const left = 'Intel Mac 的设备程序没有通过检查，这一版不带它：exit 134';
  const intel = job('device programs (Intel Mac)', 'success', left, 'Node.js 20 is deprecated');
  const f = github(t, [{ ...going(intel, job('candidate'), waiting('publish')), status: 'waiting' }]);
  const { status, stdout, stderr } = f.run('1.1.0');
  assert.equal(status, 0, stderr);
  assert.equal(JSON.parse(stdout).state, 'approval');
  assert.ok(stderr.includes(`\n${left} ${intel.html_url}\n`), stderr);
  assert.doesNotMatch(stderr, /Node\.js 20/);

  // Without a machine it is started again like the others.
  assert.deepEqual(judged(ended('failure', noMachine('device programs (Intel Mac)'), job('sign', 'skipped'))), [
    'no machine',
    'device programs (Intel Mac)',
  ]);
});

test('the command: a check that failed is named, and nothing is started again', (t) => {
  const f = github(t, [ended('failure', noMachine('compile'), job('hosted e2e', 'failure', EXIT))]);
  const { status, stdout, stderr } = f.run('70');
  assert.deepEqual([status, stdout, f.reruns()], [1, '', 0]);
  assert.match(stderr, /hosted e2e[^\n]*https:\/\/github\.com\/jobs\/hosted-e2e/);
  assert.match(f.run('1.2').stderr, /X\.Y\.Z/);
  assert.match(f.run('1.2.0').stderr, /.+/);
});
