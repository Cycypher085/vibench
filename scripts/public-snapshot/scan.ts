import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { rawGit } from './tree.ts';

type Check = [string, RegExp];
const generic: Check[] = [
  ['邮箱', /[\w.+-]+@[\w.-]+\.\w+/g],
  ['IPv4', /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
  ['用户目录', /\/Users\/[^/\s]+/g],
  ['手机号', /(?<!\d)(?:1[3-9]\d{9}|\+\d(?:[ -]?\d){7,14})(?!\d)/g],
];

export function checks() {
  const file = process.env.VIBENCH_SNAPSHOT_SCAN_FILE ?? 'kb/confidential/public-snapshot-scan.txt';
  if (!existsSync(file)) throw new Error('缺少私有精确值清单');
  const list: Check[] = [];
  for (const [i, row] of readFileSync(file, 'utf8').split(/\r?\n/).entries()) {
    if (!row.trim() || row.startsWith('#')) continue;
    const [name, pattern, ...rest] = row.split('\t');
    if (!name || !pattern || rest.length) throw new Error('清单格式错误，第 ' + (i + 1) + ' 行');
    list.push([name, new RegExp(pattern.replace(/^\(\?i\)/, ''), pattern.startsWith('(?i)') ? 'gi' : 'g')]);
  }
  if (!list.length) throw new Error('私有精确值清单为空');
  return list;
}

export function entries(tree: string) {
  const data = rawGit(['ls-tree', '-rz', tree]);
  return new TextDecoder('utf-8', { fatal: true })
    .decode(data)
    .split('\0')
    .filter(Boolean)
    .map((row) => {
      const [mode, type, sha] = row.slice(0, row.indexOf('\t')).split(' ');
      const path = row.slice(row.indexOf('\t') + 1);
      if (type !== 'blob') throw new Error('无法扫描子模块 ' + path);
      return { path, sha, mode };
    });
}

function* blobs(files: ReturnType<typeof entries>) {
  const data = rawGit(['cat-file', '--batch'], process.cwd(), files.map((f) => f.sha + '\n').join(''));
  let offset = 0;
  for (const file of files) {
    const start = data.indexOf(10, offset) + 1;
    const [sha, type, size] = data.toString('ascii', offset, start - 1).split(' ');
    if (sha !== file.sha || type !== 'blob') throw new Error('读取文件树失败');
    offset = start + Number(size) + 1;
    yield { ...file, bytes: data.subarray(start, offset - 1) };
  }
}

function inspect(text: string, path: string, list: Check[], hits: Set<string>) {
  for (const [name, regex] of list) {
    let line = 1,
      previous = 0;
    for (const m of text.matchAll(regex)) {
      line += text.slice(previous, m.index).split('\n').length - 1;
      previous = m.index;
      hits.add(name + ' ' + path + ':' + line);
    }
  }
}

function leaks(dir: string, temp: string) {
  const output = join(temp, 'leaks.json');
  // 误报登记读当前工作区的，登记后不用改源提交。缺了它 gitleaks 会改用扫描目录（源提交）里的那份。
  const config = resolve('.gitleaks.toml');
  if (!existsSync(config)) throw new Error('缺少 .gitleaks.toml');
  const args = ['dir', '--no-banner', '--redact', '--config', config, '--report-format=json'];
  args.push('--report-path', output, '--exit-code=10');
  // 登记里的文件路径相对公开树根目录，不带随机临时目录前缀。
  const result = spawnSync('gitleaks', [...args, '.'], { cwd: dir });
  if (result.status === 0) return [];
  if (result.status !== 10) throw new Error('gitleaks 执行失败，请检查安装及配置');
  const findings = JSON.parse(readFileSync(output, 'utf8'));
  if (!findings.length) throw new Error('gitleaks 报告异常');
  return findings.map(
    (f: { RuleID: string; File: string; StartLine: number }) =>
      f.RuleID + ' ' + f.File.replace(dir + '/', '') + ':' + f.StartLine,
  );
}

export function scan(
  files: ReturnType<typeof entries>,
  changed: Set<string>,
  excluded: string[],
  temp: string,
  exact: Check[],
) {
  const hard = new Set<string>(),
    review = new Set<string>();
  const images: string[] = [];
  const refs: Check[] = excluded.map((p) => ['引用 ' + basename(p), new RegExp(RegExp.escape(basename(p)), 'g')]);
  const dir = join(temp, 'changed');
  mkdirSync(dir);
  for (const { path, bytes } of blobs(files)) {
    const added = changed.has(path);
    if (added) {
      // gitleaks 会自动读扫描目录里的 .gitleaksignore，源提交不能靠它放行。
      if (path !== '.gitleaksignore') {
        const target = join(dir, path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes, { flag: 'wx' });
      }
      if (/\.(png|jpe?g|svg|gif|webp|ico|avif|bmp|tiff?|heic)$/i.test(path)) images.push(path);
    }
    inspect(path, path, exact, hard);
    const data = bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes;
    if (data.subarray(0, 8000).includes(0)) continue;
    const text = data.toString();
    inspect(text, path, exact, hard);
    inspect(text, path, refs, review);
    if (added) inspect(text, path, generic, review);
  }
  const secrets = changed.size ? leaks(dir, temp) : [];
  return { hard: [...hard], review: [...review], images, secrets };
}
