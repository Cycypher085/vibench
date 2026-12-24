import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filteredTree, ruleFile } from '../../scripts/public-snapshot/filtered.ts';
import { ask, run } from './shell.ts';
import { checkPublicHistory, fetchPublic, git, local, snapshotSource } from '../../scripts/public-snapshot/tree.ts';

// Independent of the source commit's rules. Any change to the approved omissions needs review.
export const approved = [
  'kb/confidential/local-operations.md',
  'kb/confidential/operations-guide.md',
  'kb/confidential/public-snapshot-scan.txt',
  'kb/plans/2026-12-17-coordinator-memory-claude-code-prompts.md',
  ruleFile,
];

// Whatever a source has here must be left out, files added to a folder since too; one from before has nothing here.
// scripts/discord/ is the maintainer's own Discord server (A92-2, T223), the rest the maintainer keeps private
// (Q345-Q347, Q376).
const approvedPlaces = [
  '.agents/',
  'kb/notes/2026-12-21-product-research/',
  'kb/plans/2026-12-22-survey-sheet-email.md',
  'kb/plans/2026-12-22-survey-sheet-mirror.md',
  'kb/plans/2026-12-22-teleprompter/',
  'kb/plans/2026-12-24-teleprompter-open-asr/',
  'scripts/discord/',
  'video/',
];

// Notes left out like the places above (Q345), known by the SHA-256 of their path: this file is public and their names
// are not.
const approvedUnnamed = [
  '6c9690e7e3683ef7d9c2570c993885416f2de95cb706f99b0990ec464ddb5b18',
  '4b03a709cad127bbb8aba939e9c3338a0adb6e5921799cb5cfdcd5f4d605a89b',
];
const unnamed = (path: string) => approvedUnnamed.includes(createHash('sha256').update(path).digest('hex'));

// The notes of kb/notes/2026-12-21-product-research/ in a source from before the folder: known by their date, because
// this file is public and their names are not (Q346).
const optionalNotes = /^kb\/notes\/2026-12-21-[^/]+$/;

// Drafts and notes written on 2026-12-21, left out of the 1.2.5 snapshot on the maintainer's decision (Q179).
// The mockup came later, on the maintainer's decision too (#150), and so did the plan of 2026-12-22 that builds on
// them (#150, Q70).
// They may be excluded but need not be; the approved set above must always be.
const optional = [
  'kb/plans/2026-12-21-next-item/index.md',
  'kb/plans/2026-12-21-next-item/mockups/next-item.html',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/artifact-bundles.md',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/artifact-questions.md',
  // What artifact-questions.md is called since 2026-12-22 (#150). A source from before has the old name.
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/artifact-review.md',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/index.md',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/mockups/acceptance-page.html',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/mockups/artifact-review.html',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/mockups/pointed-messages.html',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/pointed-messages.md',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/reporting-results.md',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/verification-evidence.md',
  'kb/plans/2026-12-21-worker-questions-and-artifact-loop/worker-questions.md',
  'kb/plans/2026-12-22-plan-page/index.md',
  'kb/plans/2026-12-22-plan-page/mockups/bundled-sqlite.html',
  'kb/plans/2026-12-22-plan-page/mockups/message-search.html',
  'kb/plans/2026-12-22-plan-page/mockups/self-check.html',
  'kb/plans/2026-12-22-plan-page/new-viewer.md',
];

/**
 * Refuses a source whose rules leave out anything not approved, or publish what must be left out. `excluded` and
 * `published` are its files, split by its rules.
 */
export function checkOmissions(excluded: string[], published: string[]): void {
  const inPlace = (path: string) =>
    unnamed(path) || approvedPlaces.some((place) => (place.endsWith('/') ? path.startsWith(place) : path === place));
  const mayLeaveOut = (path: string) => optional.includes(path) || optionalNotes.test(path);
  const extra = excluded.filter((path) => !approved.includes(path) && !mayLeaveOut(path) && !inPlace(path));
  const missing = [...approved.filter((path) => !excluded.includes(path)), ...published.filter(inPlace)];
  if (!extra.length && !missing.length) return;
  const parts = [
    ...(extra.length ? ['名单以外多排除了：' + extra.join('、')] : []),
    ...(missing.length ? ['必须排除却没有排除：' + missing.join('、')] : []),
  ];
  throw Error('排除范围与 deploy/release/snapshot.ts 批准的名单不符。' + parts.join('。'));
}

function expectedTree(source: string) {
  const temp = mkdtempSync(join(tmpdir(), 'vibench-filter-'));
  try {
    const { tree, excluded, files } = filteredTree(source, temp);
    // Independently pin the complete approved tree for the historical redactions.
    if (source === '270b8d6933366230547b2edcacc8f57033668062' && tree !== '91d257932ab778c1c669e1247794a47d97be3dcc')
      throw Error('脱敏后的完整文件树与批准结果不符');
    checkOmissions(
      excluded,
      files.map((file) => file.path),
    );
    return tree;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function releaseSnapshot(source: string) {
  if (local !== undefined) throw Error('发布核验禁止覆盖公开仓库地址');
  const tree = expectedTree(source);
  console.log('过滤文件树 ' + tree);
  const head = ask(() => fetchPublic(true));
  checkPublicHistory(head);
  const matches = git('log', '--format=%H', '--fixed-strings', '--grep=Snapshot-Of: ' + source, head)
    .split('\n')
    .filter(Boolean);
  if (matches.length !== 1 || snapshotSource(matches[0]) !== source)
    throw Error('公开 master 缺少唯一有效的 Snapshot-Of: ' + source);
  const target = matches[0];
  if (git('rev-parse', target + '^{tree}') !== tree) throw Error('公开快照文件树与私有来源过滤结果不一致');
  console.log('公开快照 ' + target);
  return { target, tree };
}

export const sourceTag = (version: string) => 'source/v' + version;

/**
 * Keeps the private commit a version is of, for good: the public snapshot names it, the next snapshot is compared with
 * it, and the next hotfix starts there. A hotfix's is on no branch that stays, and git deletes what nothing points at.
 * The tag of a version that is not public yet moves with it.
 */
export function keepSource(version: string, source: string, repo = process.cwd()): void {
  const tag = sourceTag(version);
  run('git', '-C', repo, 'tag', '--force', '--no-sign', tag, source);
  console.error(`${version} 的私有来源 ${source} 由标签 ${tag} 留住。推到私有仓库：git push origin ${tag}`);
}
