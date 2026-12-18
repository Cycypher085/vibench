import { parseArgs } from 'node:util';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { match, parseRules } from './rules.ts';
import { buildTree, fetchPublic, git, push, rawGit, snapshot, sourceOf } from './tree.ts';
import { checks, entries, scan } from './scan.ts';
import { report } from './report.ts';

const file = 'scripts/public-snapshot/exclude.txt';
const day = new Date().toLocaleDateString('sv-SE');
const base = 'tmp/' + day + '-public-snapshot';
const read = (path: string) => readFileSync(path, 'utf8');

function exclusions(source: string) {
  const paths = entries(source).map((f) => f.path);
  const content = paths.includes(file) ? rawGit(['show', source + ':' + file]).toString() : '';
  if ((existsSync(file) ? read(file) : '') !== content) console.warn('工作区的规则和这次用的不一样，以提交为准');
  if (!paths.includes(file)) return [];
  const rules = match(parseRules(content), paths);
  if (rules[0]?.pattern !== file) throw new Error('首条规则必须排除规则文件自身');
  return rules;
}

function validate(message: string, source: string) {
  const lines = message.trim().split('\n');
  const n = lines.slice(1, -1).filter((l) => l.trim()).length;
  if (
    message.includes('待写') ||
    !/^Vibench 快照 \d{4}-\d{2}-\d{2}$/.test(lines[0]) ||
    n < 3 ||
    n > 8 ||
    lines.at(-1) !== 'Snapshot-Of: ' + source ||
    message.split('Snapshot-Of:').length !== 2
  ) {
    throw new Error('请检查快照标题、正文（3–8 行，替换待写）及来源尾注');
  }
}

function main(temp: string) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      rev: { type: 'string' },
      message: { type: 'string' },
      confirm: { type: 'string' },
    },
  });
  const publish = positionals[0] === 'publish';
  if (
    positionals.length !== 1 ||
    (publish
      ? !values.rev || !values.message
      : positionals[0] !== 'prepare' || values.confirm !== undefined || values.message !== undefined)
  ) {
    throw new Error('prepare [--rev master] 或 publish --rev <提交> --message <message.txt> [--confirm <树前12位>]');
  }
  if (publish && !values.confirm) {
    console.log('将重新准备并只向公开 master 追加一个快照。未提供 --confirm，不推送。');
    return 0;
  }
  if (git('rev-parse', '--show-prefix')) throw new Error('请在仓库根目录运行');
  const source = git('rev-parse', '--verify', '--end-of-options', (values.rev ?? 'master') + '^{commit}');
  const rules = exclusions(source);
  const exact = checks();
  const excluded = [...new Set(rules.flatMap((r) => r.paths))];
  const tree = buildTree(source, excluded, process.cwd(), temp);
  const short = tree.slice(0, 12);
  const parent = fetchPublic();
  const previous = sourceOf(parent);
  const dir = publish ? dirname(values.message!) : join(base, short);
  const state = join(dir, 'prepared.json');
  const identity = JSON.stringify({ source, parent, tree });
  if (publish && (values.confirm !== short || !existsSync(state) || read(state) !== identity)) {
    throw new Error('确认哈希、来源或公开 master 已变化，请先手工核对外部改动并重新准备');
  }
  if (tree === git('rev-parse', parent + '^{tree}')) {
    console.log(tree, '没有变化，不需要发');
    return 0;
  }
  if (!rules.length) throw new Error('旧版本没有排除规则，只能重放相同快照，不能发布');
  const files = entries(tree);
  const remaining = new Set(files.map((f) => f.path));
  if (excluded.some((path) => remaining.has(path))) throw new Error('排除不完整，禁止发布');
  mkdirSync(dir, { recursive: true });
  const path = values.message ?? join(dir, 'message.txt');
  const draft = 'Vibench 快照 ' + day + '\n\n待写\n\nSnapshot-Of: ' + source + '\n';
  if (
    !publish &&
    (!existsSync(path) ||
      !read(path)
        .trimEnd()
        .endsWith('Snapshot-Of: ' + source))
  )
    writeFileSync(path, draft);
  const message = read(path);
  if (publish) validate(message, source);
  const commit = snapshot(tree, parent, message);
  const changed = new Set(
    git('diff', '--no-renames', '--name-only', '-z', '--diff-filter=AMT', parent, tree).split('\0').filter(Boolean),
  );
  const result = scan(files, changed, excluded, temp, exact);
  for (const [name, regex] of exact) if (regex.test(message)) result.hard.push(name + ' message.txt');
  if (report(dir, source, previous, parent, tree, rules, result, message, exact)) return 1;
  if (!publish) {
    writeFileSync(state, identity);
    return 0;
  }
  push(commit, parent);
  const reportPath = join(dir, 'report.md');
  appendFileSync(reportPath, '\n已推送 ' + commit + '，等待匿名回读。\n');
  const actual = fetchPublic(true);
  const ok = actual === commit && git('rev-parse', actual + '^{tree}') === tree;
  appendFileSync(reportPath, '匿名回读 ' + actual + (ok ? ' 提交和树一致\n' : ' 核对失败\n'));
  if (!ok) throw new Error('已推送，匿名回读不一致，请人工检查');
  console.log('已发布并核对', commit);
  return 0;
}

let temp: string | undefined;
try {
  mkdirSync(base, { recursive: true });
  temp = mkdtempSync(resolve(base, 'work-'));
  process.exitCode = main(temp);
} catch (error) {
  console.error(error instanceof SyntaxError ? '请检查清单正则和扫描输出格式' : (error as Error).message);
  process.exitCode = 2;
} finally {
  if (temp) rmSync(temp, { recursive: true, force: true });
}
