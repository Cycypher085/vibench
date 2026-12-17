import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { expect, it } from '@vibench/test-kit';

const domain = join(import.meta.dirname, '../src/domain');

function codeOf(file: string) {
  return readFileSync(join(domain, file), 'utf8').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
}

function sources(folder: string) {
  return readdirSync(join(domain, folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => join(folder, file));
}

function dependencies(file: string) {
  const source = readFileSync(join(domain, file), 'utf8');
  return [...source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"](\.[^'"]+)['"]/g)].map((match) =>
    normalize(join(dirname(file), match[1]!)),
  );
}

it('执行列只经 runs.ts 读写，核心和看板只能更新自己的列', () => {
  const leaks: string[] = [];
  for (const path of sources('..')) {
    // Offline copy and project move operate on all four tables in one transaction.
    if (['../db/schema.ts', '../cli/dev-to-live.ts', '../cli/issue-move.ts'].includes(path)) continue;
    const file = path.replace(/^\.\.\/domain\//, '');
    const source = codeOf(path);
    if (file !== 'issue-sessions/runs.ts' && /\b(issueRuns|issue_runs)\b/.test(source)) leaks.push(file);
    if (!file.startsWith('kanban/') && !file.startsWith('issue-views/') && /\b(kanbanPlacements|kanban_placements)\b/.test(source)) leaks.push(file);
    if (!file.startsWith('kanban/') && /\.(?:insert|update|delete)\(kanbanPlacements\)|\b(?:UPDATE|INSERT INTO|DELETE FROM) kanban_placements\b/i.test(source)) leaks.push(file);
    if (file !== 'issues/changes.ts' && /\.(?:insert|update|delete)\(issueRevisions\)|\b(?:UPDATE|INSERT INTO|DELETE FROM) issue_revisions\b/i.test(source)) leaks.push(file);
    if (!file.startsWith('issues/') && /\.(?:update|insert)\(issues\)|\b(?:UPDATE|INSERT INTO) issues\b/i.test(source)) leaks.push(file);
  }
  expect(leaks).toEqual([]);
});

it('当前库的测试只经 support/insert-issue.ts 建 Issue', () => {
  expect(
    sources('../../test').filter(
      (file) =>
        file !== '../../test/support/insert-issue.ts' && /\.insert\(issues\)|INSERT\s+INTO\s+issues\b/i.test(codeOf(file)),
    ),
  ).toEqual([]);
});

it('Issue 不引用执行、看板、合成读取或它们的表', () => {
  const forbidden =
    /\b(categories|kanbanPlacements|issueRuns|issueRunActivities|issueAttentionSpans|issueItems|issueItemVersions|issueQueue|issueWorktrees|issueChoices|sessions|sessionItems|sessionReports|sessionReportFiles|submissions|submissionFiles|removedPlanRequests|followUpAgentSettings)\b/;
  for (const file of sources('issues')) {
    expect(dependencies(file).filter((path) => /^(issue-views|issue-sessions|kanban)\//.test(path))).toEqual([]);
    const code = readFileSync(join(domain, file), 'utf8').replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '');
    expect({ file, table: code.match(forbidden)?.[0] }).toEqual({ file, table: undefined });
  }
});

it('执行不引用合成读取，只有合成读取构造 issue.updated', () => {
  const files = sources('.');
  expect(
    files.filter((file) => /type:\s*['"]issue\.updated['"]/.test(readFileSync(join(domain, file), 'utf8'))),
  ).toEqual(['issue-views/issue.ts']);
  for (const file of sources('issue-sessions')) {
    expect(dependencies(file).filter((path) => path.startsWith('issue-views/'))).toEqual([]);
  }
});

it('看板不依赖合成读取，执行不引用看板和类别', () => {
  for (const file of sources('kanban')) {
    expect(dependencies(file).filter((path) => path.startsWith('issue-views/'))).toEqual([]);
  }
  const sessions = sources('issue-sessions');
  const imports = sessions.flatMap((file) =>
    dependencies(file)
      .filter((path) => path.startsWith('kanban/'))
      .map((path) => [file, path]),
  );
  expect(imports).toEqual([]);
  expect(
    sessions.filter((file) =>
      /\b(categories|kanbanPlacements)\b/.test(readFileSync(join(domain, file), 'utf8').replace(/['"][^'"]*['"]/g, '')),
    ),
  ).toEqual([]);
});

it('动态的推送只由合成读取拼，动态表和区间只在对应模块读写', () => {
  const all = sources('..');
  expect(all.filter(file => /type:\s*['"]issue\.activity\.updated['"](?!\s*\}\s*>)/.test(codeOf(file))))
    .toEqual(['../domain/issue-views/activities.ts']);
  expect(all.filter(file => /\b(?:issueActivities\.|(?:from|insert|update|delete)\(\s*issueActivities\b)(?!\$inferSelect)|\b(?:INTO|UPDATE|FROM)\s+issue_activities\b/i.test(codeOf(file))).sort()).toEqual([
    '../domain/issue-views/activities.ts',
    '../domain/issues/activities.ts',
    '../domain/issues/comments.ts',
  ]);
  expect(sources('.').filter(file => /\bissueRunActivities\b/.test(codeOf(file))).sort()).toEqual([
    'issue-sessions/activities.ts',
    'issue-sessions/attention-spans.ts',
    'issue-views/activities.ts',
  ]);
  expect(sources('.').filter(file => /\bissueAttentionSpans\b/.test(codeOf(file))))
    .toEqual(['issue-sessions/attention-spans.ts']);
  expect(all.filter(file => /\.attentionPushedSince\b/.test(codeOf(file))))
    .toEqual(['../domain/issue-sessions/runs.ts']);
});

it('附件绑定、读取和暂存只经 Issue，文件回收核对附件引用', () => {
  const all = sources('.');
  expect(all.filter(file => /\bissueAttachments\b(?!\s*\()/.test(codeOf(file))).sort())
    .toEqual(['files.ts', 'issues/attachments.ts']);
  expect(all.filter(file => /\battachmentUploads\b/.test(codeOf(file)))).toEqual(['issues/attachments.ts']);
  expect(all.filter(file => /\b(?:bindAttachments|attachmentsOf|attachmentFiles)\s*\(\s*tx:/.test(codeOf(file))))
    .toEqual(['issues/attachments.ts']);
  expect(all.filter(file => /(?:issueItems\.type,|type:)\s*['"]attachment['"]/.test(codeOf(file)))).toEqual([]);
});
