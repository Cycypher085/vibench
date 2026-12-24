import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from '@vibench/test-kit';
import { hardware } from '../src/relay/machine.ts';
import { hostedServer } from './support/passkeys.ts';

// A synchronous spawn can spin forever in Bun 1.4.2, and the Server's only thread with it: no timeout ends it
// (kb/plans/2026-12-22-spawnsync-hang.md).

/** node:child_process ends in these two; this package has no Bun types. */
const bun = (globalThis as unknown as { Bun: { spawn(): unknown; spawnSync(): unknown } }).Bun;
const src = join(import.meta.dirname, '../src');

function codeOf(file: string) {
  return readFileSync(join(src, file), 'utf8').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
}

afterEach(() => {
  vi.restoreAllMocks();
});

it('产品代码（src/cli/ 之外）不同步起进程', () => {
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.startsWith('cli/'),
  );
  expect(files).toContain('relay/machine.ts');
  expect(files.filter((file) => /\b(?:spawnSync|execSync|execFileSync)\b/.test(codeOf(file)))).toEqual([]);
});

it('起一个已加入中转的测试 Server 不起任何子进程', async () => {
  const sync = vi.spyOn(bun, 'spawnSync');
  const async = vi.spyOn(bun, 'spawn');
  const read = vi.spyOn(hardware, 'read');
  const server = await hostedServer();
  // Closing waits for the relay's start, which listen() does not.
  await server.close();
  expect(read).toHaveBeenCalled();
  expect(sync).not.toHaveBeenCalled();
  expect(async).not.toHaveBeenCalled();
});
