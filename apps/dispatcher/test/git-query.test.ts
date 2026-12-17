// T4 (ri-tcc-back): a read-only git query in a repository behind a waiting privacy prompt never answered,
// and the git process stayed. Queries now have a time limit; a stuck one is killed and named.
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommandError } from '../src/errors.ts';
import { GIT_QUERY_TIMEOUT_MS, gitQuery } from '../src/git.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-git-query-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

test('a query that does not answer in time is killed and fails git_failed, without waiting for its pipes', async () => {
  const started = Date.now();
  // The alias's shell outlives the killed git and keeps the pipes open for 2 s.
  const error = await gitQuery(tmp, ['-c', 'alias.hang=!sleep 2', 'hang'], 100).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(CommandError);
  expect(error).toMatchObject({ code: 'git_failed', message: `git hang did not answer within 0.1 s in ${tmp}` });
  expect(Date.now() - started).toBeLessThan(1000);
});

test('a query in time is its output, non-zero exits included, and takes no optional locks', async () => {
  expect(await gitQuery(tmp, ['-c', 'alias.locks=!echo "$GIT_OPTIONAL_LOCKS"', 'locks'])).toEqual({
    exitCode: 0,
    stdout: '0\n',
    stderr: '',
  });
  expect((await gitQuery(tmp, ['rev-parse', '--show-toplevel'])).exitCode).not.toBe(0);
});

test('the limit leaves the server time to hear the answer: it waits 30 s for a command', () => {
  expect(GIT_QUERY_TIMEOUT_MS).toBe(20_000);
});
