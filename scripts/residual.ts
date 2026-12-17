import { spawnSync } from 'node:child_process';
import { excludedPaths, exemptions, oldTerm } from './residual-exemptions.ts';

export function classifyLine(path: string, line: string) {
  let remaining = line;
  const reasons = new Set<string>();
  for (const { files, pattern, reason } of exemptions) {
    if (files && !files.includes(path)) continue;
    remaining = remaining.replace(pattern, fragment => {
      if (oldTerm.test(fragment)) reasons.add(reason);
      // Keep adjacent fragments separate so that removing one cannot create another exemption.
      return '\0';
    });
  }
  return { reasons, unknown: oldTerm.test(remaining) };
}

export function scanTerminology(root: string | URL) {
  // -I skips binary files. --untracked also checks new source files before staging and respects .gitignore.
  const result = spawnSync('git', [
    'grep', '--untracked', '--no-color', '--no-ext-grep', '-I', '-i', '-n', '-z', '-E', '-e', oldTerm.source,
    '--', '.', ...excludedPaths.map(path => `:(exclude,glob)${path}`),
  ], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0 && result.status !== 1) throw Error(`git grep: ${result.stderr.trim() || result.signal}`);

  const unknown: string[] = [];
  const classified: string[] = [];
  const counts = new Map<string, number>();
  // With -z and -n Git separates the filename and line number with NUL, even for unusual filenames.
  for (const [, path, number, line] of result.stdout.matchAll(/([^\0]+)\0(\d+)\0([^\n]*)\n/g)) {
    const hit = classifyLine(path, line);
    const location = `${path}:${number}\t${line.trim()}`;
    if (hit.unknown) {
      unknown.push(location);
      continue;
    }
    classified.push(`${[...hit.reasons].join('、')}\t${location}`);
    for (const reason of hit.reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return { unknown, classified, counts };
}

if (import.meta.main) {
  const { unknown, classified, counts } = scanTerminology(new URL('..', import.meta.url));
  for (const line of classified) console.log(line);
  for (const line of unknown) console.error(`未分类\t${line}`);
  for (const [reason, count] of counts) console.log(`${count}\t${reason}`);
  console.log(`已分类 ${classified.length} 行，未分类 ${unknown.length} 行`);
  process.exitCode = Number(unknown.length > 0);
}
