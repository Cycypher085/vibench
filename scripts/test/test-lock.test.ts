import { test, type TestContext } from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  acquireLock,
  enterOnce,
  releaseLock,
  needsLock,
  trackGroup,
  testTiming,
  machine,
  parseProcesses,
  sampleLoad,
  type Machine,
} from '../test-lock.ts';

test('timing separates queue and execution, including interruption before execution', () => {
  let now = 10;
  const timing = testTiming(() => now);
  timing.onQueue();
  now += 61000;
  assert.equal(timing.summary(), '排队 61.000s，运行 0.000s');
  timing.start();
  now += 125;
  assert.equal(timing.summary(), '排队 61.000s，运行 0.125s');
});

test('standalone package commands append one timing line even on failure, nested runs do not', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'package-log-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'packages/home');
  mkdirSync(cwd, { recursive: true });
  const log = join(root, 'tmp/test-runs/packages.log');
  const run = (locked: string) =>
    spawnSync(
      process.execPath,
      [join(import.meta.dirname, '../test-lock.ts'), process.execPath, '-e', 'process.exit(3)', '--'],
      { cwd, encoding: 'utf8', env: { ...process.env, npm_lifecycle_event: 'test', VIBENCH_TEST_LOCKED: locked } },
    );
  for (const locked of ['0', '0', '1']) {
    const result = run(locked);
    assert.equal(result.status, 3, result.stderr);
    if (locked === '0') assert.match(result.stderr, /packages\/home pnpm test 排队 0\.000s，运行 \d+\.\d{3}s/);
  }
  assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2);
});

// The stand-in for Bun starts the script again by itself and stops at the third time, guard or no guard.
for (const [options, cause, fix] of [
  ['--preload /x.ts', /BUN_OPTIONS="--preload \/x\.ts"/, /test-lock\.ts bun test --isolate --preload \/x\.ts -- test\//],
  ['--max-concurrency=1', /又运行了同一条命令/, /pnpm test test\//],
] as const) {
  test(`a test script that starts itself again stops at the second entry (BUN_OPTIONS=${options})`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'reentry-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const cwd = join(root, 'packages/home');
    mkdirSync(cwd, { recursive: true });
    const runs = join(root, 'runs');
    const lock = join(import.meta.dirname, '../test-lock.ts');
    const result = spawnSync(process.execPath, [lock, 'bun', 'test', '--isolate', '--'], {
      cwd,
      encoding: 'utf8',
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: `${join(import.meta.dirname, 'fixtures/reentry')}:${process.env.PATH}`,
        npm_lifecycle_event: 'test',
        BUN_OPTIONS: options,
        STAND_IN_RUNS: runs,
        STAND_IN_NODE: process.execPath,
        STAND_IN_LOCK: lock,
      },
    });
    assert.equal(readFileSync(runs, 'utf8'), 'run\n');
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /packages\/home/);
    assert.match(result.stderr, cause);
    assert.match(result.stderr, fix);
  });
}

test('an entry is refused only inside itself: the root, its packages and their other scripts nest', () => {
  const root = enterOnce('/r pnpm test', {});
  assert.ok(root);
  const home = enterOnce('/r/packages/home pnpm test', root);
  assert.ok(home);
  assert.ok(enterOnce('/r/packages/http pnpm test', home));
  assert.ok(enterOnce('/r/packages/home pnpm test:build', home));
  assert.ok(enterOnce('/other/packages/home pnpm test', home));
  assert.equal(enterOnce('/r/packages/home pnpm test', home), null);
  assert.equal(enterOnce('/r pnpm test', home), null);
});

test('no package script can start itself again through BUN_OPTIONS', () => {
  // With an option and its value apart (--preload <file>), `bun build` runs the script named build instead (#165).
  const root = join(import.meta.dirname, '../..');
  const files = ['apps', 'packages']
    .flatMap((parent) => readdirSync(join(root, parent)).map((name) => join(root, parent, name, 'package.json')))
    .filter((file) => existsSync(file));
  const open = files.flatMap((file) =>
    Object.entries<string>(JSON.parse(readFileSync(file, 'utf8')).scripts ?? {})
      .filter(([name, script]) => script.split(' ').some((word, i, words) => word === 'bun' && words[i + 1] === name))
      .filter(([, script]) => !/test-lock\.ts |env -u BUN_OPTIONS bun /.test(script))
      .map(([name]) => `${file.slice(root.length + 1)} ${name}`),
  );
  assert.deepEqual(open, []);
});

test('packages queue whole suites and browsers, but allow selected ordinary files and nested commands', () => {
  const file = import.meta.filename;
  for (const pkg of ['server', 'web', 'cli', 'dispatcher', 'relay', 'sessions', 'coordinator', 'e2e']) {
    assert.ok(needsLock(pkg, 'test', [], {}));
    assert.ok(!needsLock(pkg, 'test', [file], {}));
    assert.ok(needsLock(pkg, 'test', Array(4).fill(file), {}));
    assert.ok(!needsLock(pkg, 'test', [], { VIBENCH_TEST_LOCKED: '1' }));
  }
  assert.equal(needsLock('vibench', 'typecheck', [], {}), false);
  for (const cmd of ['test:stories', 'test:build', 'test:hosted', 'e2e']) assert.ok(needsLock('web', cmd, [file], {}));
  assert.ok(needsLock('noise', 'test', [file], {}));
  assert.ok(!needsLock('connection', 'test', [], {}));
  assert.ok(needsLock('web', 'test', ['-t', file], {}));
  assert.ok(!needsLock('web', 'test', [file, '-t', 'one'], {}));
  assert.ok(needsLock('web', 'test', [file, '--project=stories'], {}));
  assert.ok(needsLock('web', 'test', ['test/missing.test.ts'], {}));
});

test('old lock leaves one slot, then waiters follow ticket order, even when second waiter wakes first. Time starts at acquisition', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'test-queue-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const lock = join(dir, 'lock');
  const owner = { pid: process.pid, cwd: dir, command: 'old', startedAt: new Date(0).toISOString() };
  mkdirSync(lock);
  const path = join(lock, 'owner.json');
  writeFileSync(path, JSON.stringify({ ...owner, startedAt: new Date().toISOString() }));
  const free = await acquireLock(
    lock,
    { ...owner, command: 'new' },
    { wait: async () => assert.fail('second slot free') },
  );
  assert.equal(free, lock + '.2');
  const wakes: (() => void)[] = [];
  const wait = () => new Promise<void>((resolve) => wakes.push(resolve));
  const first = acquireLock(lock, { ...owner, command: 'first' }, { wait });
  const second = acquireLock(lock, { ...owner, command: 'second' }, { wait });
  releaseLock(lock, process.pid);
  wakes[1]!();
  await Promise.resolve();
  assert.equal(wakes.length, 3);
  wakes[0]!();
  await first;
  const current = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(current.command, 'first');
  assert.notEqual(current.startedAt, owner.startedAt);
  releaseLock(lock, process.pid);
  wakes[2]!();
  await second;
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).command, 'second');
});

test('a dead owner leaves its running process group protected', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'test-group-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const lock = join(dir, 'lock');
  const owner = { pid: process.pid, command: 'test', cwd: dir, startedAt: new Date().toISOString() };
  await acquireLock(lock, { ...owner, pid: process.ppid });
  await acquireLock(lock, owner, { wait: async () => assert.fail('second slot free') });
  trackGroup(lock + '.2', 123);
  let running = true;
  let waits = 0;
  await acquireLock(lock, owner, {
    alive: (pid) => pid === process.ppid || (pid === -123 && running),
    wait: async () => {
      running = false;
      assert.equal(++waits, 1);
    },
  });
  assert.equal(waits, 1);
  assert.equal(JSON.parse(readFileSync(lock + '.2/owner.json', 'utf8')).pid, process.pid);
});

test('a legacy waiter keeps priority on the first slot while a new client uses the second', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'test-mixed-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const lock = join(dir, 'lock');
  mkdirSync(lock + '.queue');
  writeFileSync(join(lock + '.queue', '000-' + process.pid), '');
  const owner = { pid: process.pid, cwd: dir, command: 'new', startedAt: '' };
  assert.equal(await acquireLock(lock, owner, { wait: async () => assert.fail('legacy waiter') }), lock + '.2');
  mkdirSync(lock);
});

test('pnpm summaries in the same workspace cannot overwrite each other', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'test-summary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const lock = join(dir, 'lock');
  const owner = { pid: process.pid, cwd: dir, command: 'pnpm test', startedAt: '', summary: true };
  await acquireLock(lock, owner);
  let waited = false;
  await acquireLock(
    lock,
    { ...owner, command: 'pnpm test:all' },
    {
      wait: async () => {
        waited = true;
        releaseLock(lock, process.pid);
      },
    },
  );
  assert.ok(waited);
  assert.equal(await acquireLock(lock, { ...owner, cwd: '/other' }, { wait: async () => assert.fail() }), lock + '.2');
});

// ---- what the summary says about the machine ----

type Seen = { load?: number; lane?: string | null; ps?: string; matching?: number[] };

/** Runs sampleLoad() over one entry per sample, 5 seconds apart; an entry without a reading makes that reading fail. */
function summaryOf(t: TestContext, samples: Seen[], lane = '/x/vibench-remote/2.lane') {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let i = 0;
  const read = <K extends keyof Seen>(key: K) => {
    const value = samples[i]![key];
    if (value === undefined) throw Error(`no ${key}\nsecond line`);
    return value as Exclude<Seen[K], undefined>;
  };
  const on: Machine = {
    now: () => i * 5000,
    load: () => samples[i]!.load ?? 1,
    lane: () => read('lane'),
    processes: () => parseProcesses(read('ps')),
    matching: (name) => {
      assert.equal(name, 'vibench-remote');
      return read('matching');
    },
  };
  if (lane) process.env.VIBENCH_TEST_OTHER_LANE = lane;
  const finish = sampleLoad(on);
  assert.equal(process.env.VIBENCH_TEST_OTHER_LANE, undefined, 'commands started by a test do not sample again');
  while (++i < samples.length - 1) t.mock.timers.tick(5000);
  return finish().split('\n');
}

const me = process.pid;

test('off the test machine the summary keeps the peak line and adds only the load at the start', (t) => {
  assert.deepEqual(summaryOf(t, [{ load: 4 }, { load: 12.34 }, { load: 6 }], ''), [
    '运行期间 1 分钟负载峰值 12.3',
    '起跑时 1 分钟负载 4.0',
  ]);
});

test('the summary tells our own processes on both lanes from everything else', (t) => {
  // 900 is the other lane's job, 901 its child, 902 a grandchild whose parent leaves; 50, 51 and 52 are not ours.
  const lines = summaryOf(t, [
    { load: 8, lane: null, matching: [me], ps: `1 0 9:00.00\n50 1 100:00.00\n${me} 1 0:01.00` },
    {
      load: 20,
      lane: 'stories',
      matching: [me, 900],
      ps: `1 0 9:00.00\n50 1 100:05.00\n51 50 0:02.50\n${me} 1 0:09.00\n900 1 0:01.00\n902 901 0:30.00\n901 900 0:30.00`,
    },
    // 51 is another process with a pid used before. 902 now belongs to launchd and is still ours.
    {
      load: 24,
      lane: null,
      matching: [me],
      ps: `1 0 9:00.00\n50 1 100:07.00\n51 50 0:00.50\n${me} 1 0:20.00\n902 1 0:50.00`,
    },
  ]);
  assert.equal(lines.length, 4);
  assert.equal(lines[0], '运行期间 1 分钟负载峰值 24.0');
  assert.equal(lines[1], '起跑时 1 分钟负载 8.0');
  assert.equal(lines[2], '测试机的另一条道：起跑时空闲，运行中 34% 的时间有任务（stories）');
  // 5 + 2.5 seconds, then 2 + 0.5, in 10 seconds.
  assert.match(lines[3]!, /^我们的测试之外平均占 CPU 1\.0 核（共 \d+ 核）$/);
});

test('a lane busy from the start is named, with every group seen there', (t) => {
  const ps = `${me} 1 0:01.00`;
  const lines = summaryOf(
    t,
    ['stories', 'stories', 'hosted', 'hosted'].map((lane) => ({ lane, ps, matching: [me] })),
  );
  assert.equal(lines[2], '测试机的另一条道：起跑时在跑 stories，运行中 100% 的时间有任务（stories、hosted）');
  assert.match(lines[3]!, /平均占 CPU 0\.0 核/);
});

test('a reading that always fails says so on one line, and the others still count', (t) => {
  const ps = `${me} 1 0:01.00`;
  const blind = summaryOf(t, [{ load: 0 }, {}, {}]);
  assert.equal(blind[1], '起跑时 1 分钟负载：没取到');
  assert.equal(blind[2], '测试机的另一条道：没取到（no lane）');
  assert.equal(blind[3], '我们的测试之外占的 CPU：没取到（no ps）');
  assert.equal(blind.length, 4);
  t.mock.timers.reset();
  const noCpu = summaryOf(t, Array(3).fill({ lane: null, ps, matching: [] }));
  assert.equal(noCpu[2], '测试机的另一条道：起跑时空闲，运行中 0% 的时间有任务');
  assert.equal(noCpu[3], '我们的测试之外占的 CPU：没取到（没认出自己的进程）');
});

test('a reading that fails once is skipped and counted', (t) => {
  const at = (seconds: number) => ({ lane: null, matching: [me], ps: `50 1 0:0${seconds}.00\n${me} 1 0:01.00` });
  const lines = summaryOf(t, [{}, at(0), {}, at(5)]);
  assert.equal(lines[2], '测试机的另一条道：起跑时没取到，运行中 0% 的时间有任务，另有 2 次没取到');
  assert.match(lines[3]!, /^我们的测试之外平均占 CPU 0\.5 核（共 \d+ 核），另有 2 次没取到$/);
});

test('a lane is busy only while the ticket of its last job says it is running', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'test-lane-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const lane = join(root, '2.lane');
  assert.equal(machine.lane(lane), null);
  writeFileSync(lane, 'job-1 stories');
  assert.equal(machine.lane(lane), null, 'the lane file outlives its job');
  writeFileSync(join(root, 'job-1.job'), 'job-1 stories 排队 3 秒，等待 job-0 unit');
  assert.equal(machine.lane(lane), null);
  writeFileSync(join(root, 'job-1.job'), 'job-1 stories 运行中');
  assert.equal(machine.lane(lane), 'stories');
});

test('CPU times are read in every form ps prints, and this process is in the real list', () => {
  const cpu = [...parseProcesses(' 1 0 1231:45.62\n2 1 0:00.05\n3 1 01:02:03\n4 1 2-01:00:00\n').values()].map((p) => p.cpu);
  assert.deepEqual(cpu, [73905.62, 0.05, 3723, 176400]);
  const own = machine.processes().get(me)!;
  assert.equal(own.parent, process.ppid);
  const used = process.cpuUsage();
  assert.ok(Math.abs(own.cpu - (used.user + used.system) / 1e6) < 1.5, String(own.cpu));
});

test(
  'the real pgrep finds a command and its ancestors by an argument',
  // Elsewhere -a prints the arguments. Only the test machine, a Mac, asks for this.
  { skip: process.platform !== 'darwin' },
  () => {
    const mark = `vibench-mark-${me}`;
    const code = `import(${JSON.stringify(join(import.meta.dirname, '../test-lock.ts'))}).then((m) => console.log(process.pid, ...m.machine.matching('${mark}')))`;
    const [pid, ...found] = spawnSync(process.execPath, ['-e', code, mark], { encoding: 'utf8' }).stdout.trim().split(' ');
    assert.ok(found.includes(pid!), `${pid} in ${found}`);
    assert.ok(!found.includes(String(process.ppid)));
  },
);
