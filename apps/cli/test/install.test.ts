// scripts/install.ts, used by `pnpm install-local`: the guard that keeps a
// development install out of the production Vibench home. The production home here is a temporary
// directory handed to installLocal; binary.test.ts runs the script itself against the real one.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { installLocal } from '../scripts/install.ts';
import { tempDir } from './support/run.ts';

const work = tempDir('vibench-cli-install-');
afterAll(() => work.remove());

let source: string;
let production: string;
const INSTALLED = '#!/bin/sh\necho 0.1.0\n# installed\n';

beforeAll(() => {
  // One small executable for every case: each new executable file waits for XProtect on its first run.
  // Like the real binary, this fixture uses its sidecar version when present.
  source = join(work.path, 'vibench');
  writeFileSync(source, '#!/bin/sh\nif [ -f "$0.version" ]; then cat "$0.version"; else echo 0.0.1; fi\n', { mode: 0o755 });
  production = join(work.path, 'production');
  mkdirSync(join(production, 'bin'), { recursive: true });
  writeFileSync(join(production, 'bin/vibench'), INSTALLED, { mode: 0o755 });
});

const untouched = () => {
  expect(readdirSync(join(production, 'bin'))).toEqual(['vibench']);
  expect(readFileSync(join(production, 'bin/vibench'), 'utf8')).toBe(INSTALLED);
};

describe('installLocal', () => {
  test('refuses the production home before touching it', () => {
    expect(() => installLocal(source, { home: production, production })).toThrow(/refusing to use .*production home/);
    untouched();
  });

  test('refuses a home that is a link to the production home', () => {
    const link = join(work.path, 'link');
    symlinkSync(production, link);
    expect(() => installLocal(source, { home: link, production })).toThrow(/refusing to use/);
    untouched();
  });

  test('refuses a relative home', () => {
    expect(() => installLocal(source, { home: '.vibench', production })).toThrow(/absolute/);
  });

  test('obsolete install options cannot permit a production install', () => {
    const options = { home: production, production, permitProduction: true };
    expect(() => installLocal(source, options)).toThrow(/refusing to use/);
    untouched();
  });
});

// The version of a binary is in <binary>.version when there is one (spec T3), so the installed one gets the
// source's: copied with it, or, when the source has none, a stale one from an earlier upgrade is removed.
describe('installLocal and <binary>.version', () => {
  const label = `${join(work.path, 'vibench')}.version`;
  afterEach(() => rmSync(label, { force: true }));

  test('explicit development installation can replace a newer version', () => {
    const home = join(work.path, 'replace');
    const cli = join(home, 'bin/vibench');
    writeFileSync(label, '0.16.0\n');
    installLocal(source, { home, production });
    writeFileSync(label, '0.10.0\n');
    expect(installLocal(source, { home, production })).toBe(`installed ${cli}: 0.10.0 (was 0.16.0)`);
    expect(readFileSync(`${cli}.version`, 'utf8')).toBe('0.10.0\n');
  });

  test('a source without one: a stale one next to the installed binary is removed', () => {
    const home = join(work.path, 'stale');
    const cli = join(home, 'bin/vibench');
    mkdirSync(join(home, 'bin'), { recursive: true });
    writeFileSync(cli, readFileSync(source), { mode: 0o755 });
    writeFileSync(`${cli}.version`, '0.0.0-local.202611010000\n');
    expect(installLocal(source, { home, production })).toBe(`installed ${cli}: 0.0.1 (was 0.0.0-local.202611010000)`);
    expect(existsSync(`${cli}.version`)).toBe(false);
    expect(readdirSync(join(home, 'bin'))).toEqual(['vibench']);
  });
});
