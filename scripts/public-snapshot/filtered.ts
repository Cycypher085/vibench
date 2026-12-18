import { existsSync, readFileSync } from 'node:fs';
import { match, parseRules } from './rules.ts';
import { entries } from './scan.ts';
import { buildTree, rawGit } from './tree.ts';

export const ruleFile = 'scripts/public-snapshot/exclude.txt';
const confidential = 'kb/confidential/';
const isConfidential = (path: string) => path === 'kb/confidential' || path.startsWith(confidential);

// Both the publisher and release verification must replay the source revision's rules.
export function filteredTree(source: string, temp: string) {
  const paths = entries(source).map((f) => f.path);
  const content = paths.includes(ruleFile) ? rawGit(['show', source + ':' + ruleFile]).toString() : '';
  if ((existsSync(ruleFile) ? readFileSync(ruleFile, 'utf8') : '') !== content)
    console.warn('工作区的规则和这次用的不一样，以提交为准');
  const parsed = parseRules(content);
  if (paths.some(isConfidential) && !parsed.some((rule) => rule.pattern === confidential))
    throw new Error('缺少整目录排除规则 ' + confidential + '，禁止发布');
  const rules = match(parsed, paths);
  if (paths.includes(ruleFile) && rules[0]?.pattern !== ruleFile) throw new Error('首条规则必须排除规则文件自身');
  const excluded = [...new Set(rules.flatMap((r) => r.paths))];
  const tree = buildTree(source, excluded, process.cwd(), temp);
  const files = entries(tree);
  if (files.some(({ path }) => isConfidential(path))) throw new Error('公开树包含 ' + confidential + '，禁止发布');
  const remaining = new Set(files.map((f) => f.path));
  if (excluded.some((path) => remaining.has(path))) throw new Error('排除不完整，禁止发布');
  return { tree, rules, excluded, files };
}
