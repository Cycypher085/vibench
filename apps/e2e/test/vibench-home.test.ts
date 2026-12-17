import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Stack } from '../src/stack.ts';
import { assertRunHome, runVibenchHome } from '../src/vibench-home.ts';

// P1 (plan D4): the Dispatchers and the command line of pnpm e2e and pnpm stack use <run>/vibench-home
// as their Vibench home, never the production ~/.vibench. The production home here is a directory of
// the test.

let dir: string;
let run: { root: string };
let production: string;

beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-e2e-home-')));
  run = { root: join(dir, 'run') };
  production = join(dir, 'home', '.vibench');
  mkdirSync(run.root);
  mkdirSync(production, { recursive: true });
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('运行的 Vibench 根目录是运行目录下的 vibench-home，断言放行它', () => {
  expect(runVibenchHome(run)).toBe(join(run.root, 'vibench-home'));
  expect(() => assertRunHome(run, runVibenchHome(run), production)).not.toThrow();
});

it('不在运行目录下的根目录被拒绝：别的目录、正式目录、经 .. 出去的、相对路径', () => {
  for (const home of [join(dir, 'elsewhere'), production, join(run.root, '..', 'vibench-home'), 'vibench-home'])
    expect(() => assertRunHome(run, home, production), home).toThrow(/outside the run directory/);
});

it('运行目录里指向正式目录的链接也被拒绝', () => {
  const link = join(run.root, 'vibench-home');
  symlinkSync(production, link);
  expect(() => assertRunHome(run, link, production)).toThrow(/production home/);
});

it('stack 的 status --json 里有 vibenchHome，是运行目录下的那一个', () => {
  const stack = Object.assign(Object.create(Stack.prototype), { run: { root: run.root, logDir: join(dir, 'logs') } });
  expect(stack.state().vibenchHome).toBe(join(run.root, 'vibench-home'));
});
