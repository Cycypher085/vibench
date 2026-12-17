// KI-130: observe the fake database exactly between truncation and the first write.
// The fake Server must publish a whole JSON snapshot, like SQLite's atomic migration.
import { expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NODE, readDb, writeDb } from './support/fake-package.ts';
import { tempDir } from '../support/run.ts';

test('readers see the old snapshot while the fake Server writes its migration', () => {
  const work = tempDir('vb-db-');
  try {
    const resources = join(work.path, 'resources');
    mkdirSync(join(resources, 'drizzle', '001'), { recursive: true });
    writeFileSync(join(resources, 'behaviour.json'), JSON.stringify({ start: 'migrate-then-exit' }));
    writeDb(work.path, { migrations: 0, rows: ['kept'] });
    const entry = pathToFileURL(join(import.meta.dirname, 'support/package/server-main.mjs')).href;
    // Hook only this child process. Opening with 'w' exposes the same truncation window as writeFileSync;
    // observe before writing instead of relying on scheduling, sleeps, or a lucky polling interval.
    const probe = `
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const write = fs.writeFileSync;
      fs.writeFileSync = (file, data, options) => {
        if (typeof file !== 'string' || !file.startsWith(process.env.VIBENCH_DB_PATH))
          return write(file, data, options);
        const fd = fs.openSync(file, 'w', options?.mode);
        try {
          const visible = JSON.parse(fs.readFileSync(process.env.VIBENCH_DB_PATH, 'utf8'));
          if (visible.migrations !== 0) throw new Error('published before write completed');
          process.stdout.write('reader saw old snapshot\\n');
          write(fd, data, options);
        } finally { fs.closeSync(fd); }
      };
      syncBuiltinESMExports();
      await import(${JSON.stringify(entry)});
    `;
    const result = Bun.spawnSync([NODE, '--input-type=module', '--eval', probe], {
      env: {
        VIBENCH_RESOURCE_DIR: resources,
        VIBENCH_DB_PATH: join(work.path, 'data/vibench.sqlite'),
        VIBENCH_MIGRATION_BACKUP: 'off',
      },
      stdout: 'pipe', stderr: 'pipe',
    });
    expect(result.stderr.toString()).toBe('fake server: migrated, then failed\n');
    expect(result.stdout.toString()).toBe('reader saw old snapshot\n');
    expect(result.exitCode).toBe(1);
    expect(readDb(work.path)).toEqual({ migrations: 1, rows: ['kept'] });
  } finally {
    work.remove();
  }
});
