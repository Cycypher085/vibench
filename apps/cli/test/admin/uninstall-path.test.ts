import { afterAll, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from '../support/run.ts';
import { withoutPathBlock } from '../../src/admin/uninstall-shared.ts';

const work = tempDir('vb-profile-');
afterAll(() => work.remove());
test('remove only the two lines written by the installer for both roots', () => {
  const script = readFileSync(join(import.meta.dir, '../../../../deploy/release/install.sh'), 'utf8');
  const shell =
    script.slice(script.indexOf('case ${VIBENCH_HOME'), script.indexOf('\nwork=')) +
    script.slice(
      script.indexOf('add_path()'),
      script.indexOf('if [ "$setup" = yes ]; then', script.indexOf('add_path()')),
    );
  const HOME = work.path;
  for (const root of [join(HOME, '.vibench'), join(HOME, 'My installation')]) {
    const files = ['.zprofile', '.bash_profile'].map((name) => join(HOME, name));
    for (const file of files) writeFileSync(file, 'before');
    const result = Bun.spawnSync(['/bin/bash', '-c', shell], {
      env: { HOME, VIBENCH_HOME: root, PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
    });
    expect(result.exitCode).toBe(0);
    for (const file of files) expect(withoutPathBlock(readFileSync(file, 'utf8'), root, HOME)).toBe('before\n\n');
  }
});
test('arbitrary surrounding bytes survive, ambiguous or modified blocks stay intact', () => {
  let seed = 0x561;
  const bytes = () =>
    Array.from({ length: 31 }, () =>
      String.fromCharCode((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24),
    ).join('');
  const block = '# Vibench\nexport PATH="/a b/bin:$PATH"\n';
  for (let i = 0; i < 100; i++) {
    const prefix = bytes() + '\n',
      suffix = bytes();
    for (const middle of [
      block,
      block + block,
      block.trimEnd(),
      ' ' + block,
      block.replaceAll('\n', '\r\n'),
      block.slice(10),
      block.replace('a b', 'a c'),
    ]) {
      const text = prefix + middle + suffix;
      expect(withoutPathBlock(text, '/a b', '/user')).toBe(prefix + (middle === block ? '' : middle) + suffix);
    }
  }
});
