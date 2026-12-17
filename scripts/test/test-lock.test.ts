import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { acquireLock, releaseLock, needsLock, trackGroup, testTiming } from '../test-lock.ts';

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
