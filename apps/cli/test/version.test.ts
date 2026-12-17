// The version of the binary (spec T3): the single line of `<executable>.version` next to it when that holds a
// semantic version, else the one compiled in from package.json. A release labels the same bytes with another
// version by changing only that file; development, tests and installs from before it have no such file.
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isVersion, resolveVersion, sidecarPath } from '../src/version.ts';
import { tempDir } from './support/run.ts';

const work = tempDir('vibench-cli-version-');
afterAll(() => work.remove());
const COMPILED_IN = '0.16.0';
let count = 0;

/** A binary path in a directory of its own, with `<path>.version` holding `sidecar` when given. */
function binary(sidecar?: string): string {
  const dir = join(work.path, String(++count));
  mkdirSync(dir);
  const path = join(dir, 'vibench');
  writeFileSync(path, 'binary');
  if (sidecar !== undefined) writeFileSync(sidecarPath(path), sidecar);
  return path;
}

describe('resolveVersion', () => {
  test('the sidecar <executable>.version when there is one', () => {
    expect(sidecarPath('/x/bin/vibench')).toBe('/x/bin/vibench.version');
    expect(resolveVersion(binary('0.17.2\n'), COMPILED_IN)).toBe('0.17.2');
  });

  test('prereleases and versions older than the compiled-in one count as they are', () => {
    expect(resolveVersion(binary('0.16.0-local.202611131200\n'), COMPILED_IN)).toBe('0.16.0-local.202611131200');
    expect(resolveVersion(binary('1.0.0-nightly.20261201.2'), COMPILED_IN)).toBe('1.0.0-nightly.20261201.2');
    expect(resolveVersion(binary('0.0.1\n'), COMPILED_IN)).toBe('0.0.1');
  });

  test('without a sidecar: the compiled-in version', () => {
    expect(resolveVersion(binary(), COMPILED_IN)).toBe(COMPILED_IN);
    expect(resolveVersion(join(work.path, 'missing/vibench'), COMPILED_IN)).toBe(COMPILED_IN);
  });

  test('a sidecar that does not hold one version: the compiled-in version', () => {
    for (const content of [
      '',
      '\n',
      'latest\n',
      'v0.17.0\n',
      '0.17\n',
      '0.17.0\n0.18.0\n',
      '0.17.0 local\n',
      '01.2.3\n',
    ])
      expect(resolveVersion(binary(content), COMPILED_IN)).toBe(COMPILED_IN);
  });

  test('a directory in place of the sidecar: the compiled-in version', () => {
    const path = binary();
    mkdirSync(sidecarPath(path));
    expect(resolveVersion(path, COMPILED_IN)).toBe(COMPILED_IN);
  });
});

describe('isVersion', () => {
  test.each([
    ['0.16.0', true],
    ['1.0.0', true],
    ['0.16.0-local.202611131200', true],
    ['1.0.0-nightly.20261201.2', true],
    ['1.0.0+build.5', true],
    ['', false],
    ['latest', false],
    ['0.16', false],
    ['v0.16.0', false],
    ['01.0.0', false],
    ['1.0.0-', false],
    ['1.0.0-01', false],
    [' 1.0.0', false],
  ])('%p: %p', (text, valid) => {
    expect(isVersion(text)).toBe(valid);
  });
});
