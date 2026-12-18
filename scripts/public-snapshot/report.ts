import { git, rawGit } from './tree.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import type { checks, scan } from './scan.ts';
import type { match } from './rules.ts';

export function report(
  dir: string,
  source: string,
  previous: string,
  parent: string,
  tree: string,
  rules: ReturnType<typeof match>,
  result: ReturnType<typeof scan>,
  message: string,
  exact: ReturnType<typeof checks>,
) {
  const { hard, review, images, secrets } = result;
  const blocked = hard.length + secrets.length > 0;
  const origin = git('branch', '-r', '--contains', source, '--list', 'origin/master').trim();
  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', parent, tree];
  writeFileSync(join(dir, 'diff.patch'), rawGit([...diff, '--binary']));
  const summary = [blocked ? '有必须处理的问题，不能发' : '可以发（需人工确认）', tree, join(dir, 'report.md')].join(
    ' ',
  );
  const sections = [
    '# ' + summary,
    '模式匹配可能漏掉间接提及的私事和未登记的项目名，请人工审阅 diff.patch 和图片。',
    '## 来源',
    source + '（本地 origin/master ' + (origin ? '已包含' : '未包含或未知') + '）',
    '上次快照 ' + parent + ' 来自 ' + previous,
    git('log', '--oneline', previous + '..' + source),
    '## 排除',
    ...rules.map((r) => r.pattern + ' — ' + r.reason + '\n' + r.paths.join('\n')),
    '## 变化（新增 / 修改 / 删除及增删行数）',
    git(...diff, '--name-status'),
    git(...diff, '--numstat'),
    '## 必须为 0',
    '排除遗漏 0，父提交或历史异常 0，私有精确值 ' + hard.length + '，gitleaks ' + secrets.length,
    ...hard,
    ...secrets,
    '## 人工复核（通用模式及排除文件引用）',
    ...review,
    '## 图片',
    ...images,
    '## 提交说明',
    message,
  ];
  let body = sections.join('\n\n') + '\n';
  for (const [, regex] of exact) body = body.replace(regex, '[已隐藏]');
  writeFileSync(join(dir, 'report.md'), body);
  console.log(summary, '私有命中', hard.length, 'gitleaks', secrets.length, '图片', images.length);
  return blocked;
}
