// The version of the Dispatcher binary (spec T3): the line in `<executable>.version` when that holds one
// semantic version, else package.json's, compiled in. Same rule as the command line (apps/cli/src/version.ts).
import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveVersion, sidecarPath } from '../src/version.ts';

const work = mkdtempSync(join(tmpdir(), 'vibench-dsp-version-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let count = 0;
function binary(sidecar?: string): string {
  const dir = join(work, String(++count));
  mkdirSync(dir);
  const path = join(dir, 'vibench-dispatcher');
  writeFileSync(path, 'binary');
  if (sidecar !== undefined) writeFileSync(sidecarPath(path), sidecar);
  return path;
}

test('the sidecar <executable>.version, prereleases and older versions as they are', () => {
  expect(sidecarPath('/x/bin/vibench-dispatcher')).toBe('/x/bin/vibench-dispatcher.version');
  for (const version of ['0.17.2', '0.16.0-local.202611131200', '1.0.0-nightly.20261201.2', '0.0.1'])
    expect(resolveVersion(binary(`${version}\n`), '0.1.0')).toBe(version);
});

test('no sidecar, or one without exactly one version: the compiled-in version', () => {
  expect(resolveVersion(binary(), '0.1.0')).toBe('0.1.0');
  for (const content of ['', 'latest\n', 'v0.2.0\n', '0.2\n', '0.2.0\n0.3.0\n']) expect(resolveVersion(binary(content), '0.1.0')).toBe('0.1.0');
  const dir = binary();
  mkdirSync(sidecarPath(dir));
  expect(resolveVersion(dir, '0.1.0')).toBe('0.1.0');
});
