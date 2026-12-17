// What a successful upgrade cleans up (spec C3): versions beyond service.keep_versions, never current or
// previous; upgrade snapshots beyond service.keep_snapshots, only the ones it made, never the one rollback
// needs, never links, identity-*, pre-*, before-rollback-* or anything it does not recognise.
import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, readdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pruneSnapshots, pruneVersions, stamp } from '../../src/admin/upgrade.ts';
import { tempDir } from '../support/run.ts';

const work = tempDir('vb-prune-');
afterAll(() => work.remove());

test('keep_versions: the newest by install time stay, current and previous always', () => {
  const versions = join(work.path, 'versions');
  const installed = ['0.16.0-local.1', '0.16.0-local.2', '0.16.0-local.3', '0.16.0-local.4', '0.16.0-local.5'];
  for (const [index, version] of installed.entries()) {
    mkdirSync(join(versions, version, 'bin'), { recursive: true });
    writeFileSync(join(versions, version, 'release.json'), '{}');
    // Installed in this order, a minute apart; the name does not decide.
    const at = new Date(Date.UTC(2026, 10, 13, 12, index));
    utimesSync(join(versions, version, 'release.json'), at, at);
  }
  mkdirSync(join(versions, '.incoming-123'));
  mkdirSync(join(versions, '.replaced-77'));
  // current is the oldest after a rollback; previous the second.
  expect(pruneVersions(versions, 2, ['0.16.0-local.1', '0.16.0-local.2']).sort()).toEqual(['versions/0.16.0-local.3']);
  expect(readdirSync(versions).sort()).toEqual([
    '.incoming-123',
    '.replaced-77',
    '0.16.0-local.1',
    '0.16.0-local.2',
    '0.16.0-local.4',
    '0.16.0-local.5',
  ]);
  expect(pruneVersions(join(work.path, 'none'), 3, [])).toEqual([]);
});

test('keep_snapshots: only upgrade snapshots, the oldest first, never the one rollback needs', () => {
  const backups = join(work.path, 'backups');
  const ours = (minute: number, version: string) => {
    const name = `${stamp(new Date(Date.UTC(2026, 10, 13, 12, minute)))}-${version}`;
    mkdirSync(join(backups, name), { recursive: true });
    writeFileSync(join(backups, name, 'backup.json'), '{}');
    return name;
  };
  const oldest = ours(1, '0.16.0-local.1');
  const needed = ours(2, '0.16.0-local.2');
  const third = ours(3, '0.16.0-local.3');
  const fourth = ours(4, '0.16.0-local.4');
  const newest = ours(5, '0.16.0-local.5');
  // Not ours: an archived snapshot (a link), the host identity, live's own, a rollback's, no backup.json, not a version.
  mkdirSync(join(work.path, 'archive', 'x'), { recursive: true });
  writeFileSync(join(work.path, 'archive', 'x', 'backup.json'), '{}');
  symlinkSync(join(work.path, 'archive', 'x'), join(backups, `${stamp(new Date(Date.UTC(2026, 10, 1)))}-0.15.0`));
  for (const name of [
    'identity-20261101',
    'pre-p2-20261101',
    'before-rollback-20261113T120000.000Z',
    '20261101T000000Z-0.14.0',
    '20261101T000000Z-notaversion',
  ])
    mkdirSync(join(backups, name, 'x'), { recursive: true });
  writeFileSync(join(backups, 'before-rollback-20261113T120000.000Z', 'backup.json'), '{}');
  writeFileSync(join(backups, '20261101T000000Z-notaversion', 'backup.json'), '{}');
  expect(pruneSnapshots(backups, 2, [needed]).sort()).toEqual([oldest, third].sort());
  expect(readdirSync(backups).sort()).toEqual(
    [
      needed,
      fourth,
      newest,
      `${stamp(new Date(Date.UTC(2026, 10, 1)))}-0.15.0`,
      'identity-20261101',
      'pre-p2-20261101',
      'before-rollback-20261113T120000.000Z',
      '20261101T000000Z-0.14.0',
      '20261101T000000Z-notaversion',
    ].sort(),
  );
});
