import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCommits, formatAudit, suggestedTrailer, main } from '../verified.ts';

test('audit excludes merges and docs, counts each known value once per commit, flags missing stamps', () => {
  const commit = (hash: string, paths: string[], trailers = '', parents = ['p']) => ({ hash, subject: hash, paths, trailers, parents });
  const result = summarizeCommits([
    commit('missing', ['src/a.ts']),
    commit('docs', ['README.md', 'kb/data.json']),
    commit('merge', ['src/a.ts'], '', ['p', 'q']),
    commit('ok', ['src/a.ts'], 'Verified: unit, manual\nVerified: unit'),
    commit('none', ['package.json'], 'Verified: none'),
    commit('invalid', ['src/a.ts'], 'Verified: typo'),
  ]);
  assert.deepEqual(result.missing.map((c) => c.hash), ['missing']);
  assert.deepEqual(result.invalid.map((c) => c.hash), ['invalid']);
  assert.equal(result.counts.unit, 1);
  assert.equal(result.counts.manual, 1);
  assert.equal(result.counts.none, 1);
  assert.match(formatAudit(result), /没有 Verified.*1/);
});

test('suggestion names only successful, actually run commands', () => {
  for (const command of ['unit', 'stories', 'hosted', 'deploy']) {
    assert.equal(suggestedTrailer(command, true), `提交说明带上：Verified: ${command}`);
    assert.equal(suggestedTrailer(command, false), '');
  }
  assert.equal(suggestedTrailer('all', true), '提交说明带上：Verified: unit, stories, hosted, deploy');
});

test('invalid revision stays report-only with exit code zero', () => {
  const lines: string[] = [];
  assert.equal(main(['--not-a-range'], process.cwd(), (line) => lines.push(line)), 0);
  assert.match(lines.join('\n'), /无法审计/);
});
