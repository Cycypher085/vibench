// Read-only commit audit. git supplies actual trailers, so a body example is not mistaken for a stamp.
import { execFileSync } from 'node:child_process';
export const VALUES = ['unit', 'stories', 'hosted', 'deploy', 'e2e', 'walkthrough', 'manual', 'none'] as const;
type Value = typeof VALUES[number];
export interface Commit { hash: string; subject: string; parents: string[]; paths: string[]; trailers: string }
export function summarizeCommits(commits: Commit[]) {
  const counts = Object.fromEntries(VALUES.map((v) => [v, 0])) as Record<Value, number>;
  const missing: Commit[] = [];
  const invalid: Commit[] = [];
  let eligible = 0;
  for (const commit of commits) {
    if (commit.parents.length > 1 || commit.paths.every((p) => p.endsWith('.md') || p.startsWith('kb/'))) continue;
    eligible++;
    const stamps = [...commit.trailers.matchAll(/^Verified:\s*(.*)$/gim)];
    if (!stamps.length) { missing.push(commit); continue; }
    const values = new Set(stamps.flatMap((m) => m[1]!.split(',').map((v) => v.trim())));
    if ([...values].some((v) => !VALUES.includes(v as Value))) invalid.push(commit);
    for (const value of VALUES) if (values.has(value)) counts[value]++;
  }
  return { eligible, missing, invalid, counts };
}
export function formatAudit(result: ReturnType<typeof summarizeCommits>): string {
  return [
    `代码提交 ${result.eligible}；没有 Verified: 尾注 ${result.missing.length}：`,
    ...result.missing.map((c) => `  ${c.hash.slice(0, 8)} ${c.subject}`),
    ...(result.invalid.length ? [`尾注含未知或空取值 ${result.invalid.length}：`, ...result.invalid.map((c) => `  ${c.hash.slice(0, 8)} ${c.subject}`)] : []),
    `按验证方式计数（一个提交可计入多项）：${VALUES.map((v) => `${v}=${result.counts[v]}`).join('，')}`,
  ].join('\n');
}
export function suggestedTrailer(command: string, passed: boolean): string {
  return passed ? `提交说明带上：Verified: ${command === 'all' ? 'unit, stories, hosted, deploy' : command}` : '';
}
function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}
export function readCommits(root: string, range?: string): Commit[] {
  if (range?.startsWith('-')) throw new Error('范围不能是 git 选项');
  const hashes = git(root, ['rev-list', ...(range ? [range] : ['-n', '50', 'HEAD']), '--']).trim().split('\n').filter(Boolean);
  return hashes.map((hash) => {
    const [parents = '', subject = '', trailers = ''] = git(root, ['show', '-s', '--format=%P%x00%s%x00%(trailers:only)', hash]).split('\0');
    const paths = git(root, ['diff-tree', '--root', '--no-commit-id', '--name-only', '--no-renames', '-r', '-z', hash]).split('\0').filter(Boolean);
    return { hash, subject, trailers, parents: parents.split(' ').filter(Boolean), paths };
  });
}
/** A report command must never reject a commit or fail a caller, including invalid ranges/git errors. */
export function main(args = process.argv.slice(2), root = process.cwd(), say = console.log): number {
  try {
    if (args.length > 1) throw new Error('用法：pnpm verified [<范围>]');
    say(formatAudit(summarizeCommits(readCommits(root, args[0]))));
  } catch (error) {
    say(`无法审计 Verified: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
  }
  return 0;
}
if (import.meta.main) process.exitCode = main();
