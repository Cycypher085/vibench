import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filteredTree, ruleFile } from '../../scripts/public-snapshot/filtered.ts';
import { checkPublicHistory, fetchPublic, git, local, snapshotSource } from '../../scripts/public-snapshot/tree.ts';

// Independent of the source commit's rules. Any change to the approved omissions needs review.
const approved = [
  'kb/confidential/local-operations.md',
  'kb/confidential/operations-guide.md',
  'kb/confidential/public-snapshot-scan.txt',
  'kb/plans/2026-12-17-coordinator-memory-claude-code-prompts.md',
  ruleFile,
].sort();

function expectedTree(source: string) {
  const temp = mkdtempSync(join(tmpdir(), 'vibench-filter-'));
  try {
    const { tree, excluded } = filteredTree(source, temp);
    // Independently pin the complete approved tree for the historical redactions.
    if (source === '270b8d6933366230547b2edcacc8f57033668062' && tree !== '91d257932ab778c1c669e1247794a47d97be3dcc')
      throw Error('脱敏后的完整文件树与批准结果不符');
    if (excluded.sort().join('\0') !== approved.join('\0')) throw Error('排除范围与批准的四份知识库文件和规则文件不符');
    return tree;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

export function releaseSnapshot(source: string) {
  if (local !== undefined) throw Error('发布核验禁止覆盖公开仓库地址');
  const tree = expectedTree(source);
  console.log('过滤文件树 ' + tree);
  const head = fetchPublic(true);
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
