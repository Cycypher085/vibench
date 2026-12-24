// How package.json compiles vibench-dispatcher. Bun's compiled programs read .env and bunfig.toml from the directory
// they run in unless told not to, and the Dispatcher's settings from the environment win over dispatcher.toml
// (VIBENCH_CLAUDE_PROXY, VIBENCH_SERVER_URL, VIBENCH_HOME…). It runs in the Vibench home under the main device's
// service-run, in / under a sub-device's launchd job, and wherever the shell is for `pair` and `service install`
// from the install script: none of those directories' files may change it. Measured with a compiled binary in
// private archive: 2026-12-07-rl-p4-release.md「补：Dispatcher 不读运行目录的 .env」; apps/cli/test/build.test.ts is the same.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const { scripts } = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};

test('the build reads no .env or bunfig.toml where the program runs', () => {
  const words = scripts.build!.split(' ');
  for (const flag of ['--compile', '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig'])
    expect(words).toContain(flag);
});

test.each(['x64', 'arm64'])('the build for linux-%s differs from the host\'s in the target and the place only', (arch) => {
  const script = scripts[`build:linux-${arch}`]!;
  expect(script).toContain(` --target=bun-linux-${arch} `);
  expect(script.replace(`bun-linux-${arch}`, 'bun-darwin-arm64').replace(`dist/linux-${arch}/`, 'dist/')).toBe(scripts.build!);
});
