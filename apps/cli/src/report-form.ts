// Reporter file checks and multipart snapshots. Server checks again before staging.
import type { AgentFileEntry, AgentReportManifest } from '@vibench/http';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { extname } from 'node:path';
import type { HandedIn, ReportCommand } from './args.ts';
import { CliError } from './client.ts';

const MB = 1024 * 1024;
/** The most evidence files, and the most artifacts, one report takes. */
const MAX_FILES = 20;
const MAX_FILE_BYTES = 50 * MB;
const STORED_FILE_BYTES = MB;
const MAX_REPORT_BYTES = MB;

export const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.txt': 'text/plain',
  '.log': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.csv': 'text/csv',
};
const RESERVED_NAMES = new Set(['verification-list.md', 'verification-report.md', 'review-report.md']);
const REPORT_EXTENSION = '.md';

function mimeOf(file: HandedIn): string {
  return MIME_BY_EXTENSION[extname(file.path).toLowerCase()] ?? 'application/octet-stream';
}

function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(1)} MB`;
}

/** Everything wrong with what is about to be handed in, one line each. */
function problems(report: HandedIn | null, files: HandedIn[], label = '报告'): string[] {
  const found: string[] = [];
  if (files.length > MAX_FILES) found.push(`文件最多 ${MAX_FILES} 个，这次有 ${files.length} 个（报告不算在内）`);
  if (report && extname(report.path).toLowerCase() !== REPORT_EXTENSION)
    found.push(`${label}要是 markdown 文件（${REPORT_EXTENSION}）：${report.given}`);
  const all = report ? [report, ...files] : files;
  for (const file of all) {
    const limit = file === report ? MAX_REPORT_BYTES : MAX_FILE_BYTES;
    const stat = statSync(file.path, { throwIfNoEntry: false });
    if (!stat) found.push(`找不到文件 ${file.given}`);
    else if (!stat.isFile()) found.push(`${file.given} 不是文件`);
    else if (stat.size > limit)
      found.push(`${file.given} 有 ${megabytes(stat.size)}，单个文件不能超过 ${limit / MB} MB`);
  }
  const byPath = Map.groupBy(all, (file) => file.path);
  for (const [path, same] of byPath)
    if (same.length > 1) found.push(`文件路径重复：${path}`);
  for (const file of all)
    if (!file.name.trim() || /[\r\n]/.test(file.name)) found.push(`文件名不能为空或含换行：${JSON.stringify(file.name)}`);
  const byName = Map.groupBy(all, (file) => file.name);
  for (const [name, same] of byName)
    if (same.length > 1)
      found.push(
        `${same.length} 个文件的名字都是 ${name}：${same.map((file) => file.given).join('、')}。` +
          '一次只能交一个同名的文件，用 --name <路径>=<名字> 给它们起不同的名字',
      );
  return found;
}

/** Hash large files as a stream; small parts and their hash use the same captured bytes. */
async function entry(file: HandedIn, form: FormData, maxBytes = Infinity): Promise<AgentFileEntry> {
  const before = statSync(file.path);
  if (!before.isFile() || before.size > maxBytes)
    throw new CliError(`文件在准备提交时发生变化，请重试：${file.given}`);
  const hash = createHash('sha256');
  if (before.size <= STORED_FILE_BYTES) {
    const bytes = readFileSync(file.path);
    hash.update(bytes);
    form.append('content', new File([bytes], file.path, { type: mimeOf(file) }));
  } else {
    for await (const chunk of createReadStream(file.path)) hash.update(chunk);
  }
  const after = statSync(file.path);
  if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs)
    throw new CliError(`文件在准备提交时发生变化，请重试：${file.given}`);
  return { path: file.path, name: file.name, size: before.size, sha256: hash.digest('hex'), modifiedAt: before.mtime.toISOString() };
}

/** Validate separate evidence/artifact name spaces before reading any bytes. */
export async function reportForm(command: ReportCommand): Promise<FormData> {
  const { report, reviewReport, plan, evidence, artifacts } = command;
  const found = problems(report ?? null, evidence);
  if (reviewReport) found.push(...problems(reviewReport, []));
  if (plan) found.push(...problems(plan, [], 'plan'));
  found.push(...problems(null, artifacts));
  const all = [report, reviewReport, plan, ...evidence, ...artifacts].filter((file): file is HandedIn => file !== undefined);
  for (const [path, same] of Map.groupBy(all, file => file.path))
    if (same.length > 1) found.push(`文件路径重复：${path}`);
  for (const file of [...evidence, ...artifacts])
    if (RESERVED_NAMES.has(file.name)) found.push(`${file.given} 的名称 ${file.name} 是保留名`);
  const title = command.manifest.title;
  if (title !== undefined && (!title.trim() || /[\r\n]/.test(title) || [...title].length > 80))
    found.push('产物的标题（--title）不能为空或只有空白、不能有换行，最多 80 个字符');
  if (found.length) throw new CliError('没有交上去，交之前的检查没通过：\n' + [...new Set(found)].map(problem => `- ${problem}`).join('\n'));
  const form = new FormData();
  const manifest: AgentReportManifest = { ...command.manifest };
  if (report) manifest.report = await entry(report, form, MAX_REPORT_BYTES);
  if (reviewReport) manifest.reviewReport = await entry(reviewReport, form, MAX_REPORT_BYTES);
  if (plan) manifest.plan = await entry(plan, form, MAX_REPORT_BYTES);
  if (evidence.length) {
    manifest.evidence = [];
    for (const file of evidence) manifest.evidence.push(await entry(file, form, MAX_FILE_BYTES));
  }
  if (artifacts.length) {
    manifest.artifacts = [];
    for (const file of artifacts) manifest.artifacts.push(await entry(file, form, MAX_FILE_BYTES));
  }
  form.append('manifest', JSON.stringify(manifest));
  return form;
}
