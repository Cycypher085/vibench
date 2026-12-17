import { afterAll, afterEach, expect, test, spyOn } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, openSync, ftruncateSync, closeSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentReportManifest } from '@vibench/http';
import { parseArgs } from '../src/args.ts';
import { reportForm, MIME_BY_EXTENSION } from '../src/report-form.ts';
import { renderIssue, renderSession } from '../src/render.ts';
import { sessionOne } from './support/fixtures.ts';
import { fakeServer, recordingProxy } from './support/fake-server.ts';
import { run, sessionEnv, tempDir } from './support/run.ts';

const server = fakeServer();
const work = tempDir('vibench-reports-');
const message = '已收下。Reporter 正常结束回合后生效；要改就再交一次，以最后一次为准。';
const result = { report: { id: 'rpt_test', staged: true as const }, message };
const retired = '这条命令已停用，直接结束回合，Vibench 会整理这一回合的结果';
const base = ['report', '--development', 'done', '--verification', 'none', '--conclusion', '  已完成。\n等你看。  '];
for (const name of ['summary.md', 'report.md', 'review.md', 'shot.png', 'mockup.HTML', 'bad.zip'])
  writeFileSync(join(work.path, name), `内容 ${name}\n`);
mkdirSync(join(work.path, 'other'));
writeFileSync(join(work.path, 'other/shot.png'), 'other');
for (const [name, size] of [['large.pdf', 1024 * 1024 + 1], ['limit.pdf', 50 * 1024 * 1024], ['over.pdf', 50 * 1024 * 1024 + 1], ['over.md', 1024 * 1024 + 1]] as const) {
  const fd = openSync(join(work.path, name), 'w');
  ftruncateSync(fd, size);
  closeSync(fd);
}
const call = (args: string[]) => run(args, sessionEnv(server.url), undefined, work.path);
afterEach(() => { server.requests.length = 0; server.reports.length = 0; server.set({ report: result, agentRoutes: true }); });
afterAll(() => { server.stop(); work.remove(); });

test.each([['handoff'], ['review', 'submit'], ['artifact', 'upload']].map(args => [args] as const))('retired %p exits 1 without credentials, file reads, requests or upgrades', async args => {
  for (const env of [{}, sessionEnv(server.url)]) {
    const r = await run([...args, '--report', '/missing.md', '--json'], env);
    expect(r).toEqual({ code: 1, stdout: '', stderr: `vibench：${retired}\n` });
  }
  expect(server.requests).toEqual([]);
});

test('a file-free report preserves conclusion and displays only the staging message', async () => {
  const r = await call(base);
  expect(r).toEqual({ code: 0, stdout: message + '\n', stderr: '' });
  expect(server.requests.map(r => [r.method, r.path])).toEqual([['POST', '/agent/v1/reports']]);
  expect(JSON.parse(server.reports[0]!.fields.manifest!)).toEqual({ development: 'done', verification: 'none', conclusion: base.at(-1) });
});

test('all report fields, absolute paths, fixed names, hashes, small content and large metadata', async () => {
  const r = await call(['report', '--verification=done', '--verdict', 'needs_user', '--confirm', '  真人确认  ', '--confirm', '真机',
    '--conclusion', ' 待你确认 ', '--report', 'report.md', '--review-report', 'review.md', '--evidence', 'shot.png',
    '--artifact', 'other/shot.png', '--artifact', 'large.pdf', '--title', ' 设计 ', '--summary', './summary.md',
    '--session-title', ' 标题 ', '--name', 'other/shot.png=预览.png', '--json']);
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout)).toEqual(result);
  const submitted = server.reports[0]!;
  const manifest: AgentReportManifest = JSON.parse(submitted.fields.manifest!);
  expect(manifest).toMatchObject({ verification: 'done', verdict: 'needs_user', confirmItems: ['  真人确认  ', '真机'], conclusion: ' 待你确认 ', title: ' 设计 ', sessionTitle: ' 标题 ', summary: join(realpathSync(work.path), 'summary.md') });
  expect(manifest.development).toBeUndefined();
  expect(manifest.report!.name).toBe('verification-report.md');
  expect(manifest.reviewReport!.name).toBe('review-report.md');
  expect(manifest.artifacts!.map(f => f.name)).toEqual(['预览.png', 'large.pdf']);
  const entries = [manifest.report!, manifest.reviewReport!, ...manifest.evidence!, ...manifest.artifacts!];
  expect(submitted.parts).toHaveLength(4);
  for (const part of submitted.parts) {
    expect(part.field).toBe('content');
    const entry = entries.find(f => f.path === part.filename)!;
    expect(entry.size).toBe(part.bytes.length);
    expect(entry.sha256).toBe(createHash('sha256').update(part.bytes).digest('hex'));
    expect(entry.modifiedAt).toMatch(/^\d{4}-/);
  }
  const large = manifest.artifacts![1]!;
  expect(large.size).toBe(1024 * 1024 + 1);
  expect(large.sha256).toBe(createHash('sha256').update(new Uint8Array(large.size)).digest('hex'));
});

test('same display name across evidence and artifacts is allowed', async () => {
  const r = await call(['report', '--verification', 'done', '--verdict', 'pass', '--conclusion', '通过', '--evidence', 'shot.png', '--artifact', 'other/shot.png', '--title', '图']);
  expect(r.code).toBe(0);
});

test.each([
  ['report'], [...base, '--development', 'none'], [...base, '--verdict', 'maybe'], [...base, '--verification', 'maybe'],
  [...base, '--issue', '1'], [...base, '--confirm'], [...base, '--evidence'], [...base, '--unknown', 'x'],
  [...base, '--name', 'missing.png=x'], [...base, '--report', 'report.md', '--name', 'report.md=x'],
  ['report', '--verification', 'done', '--conclusion', 'x'],
  ['report', '--verification', 'done', '--verdict', 'needs_user', '--conclusion', 'x', '--report', 'report.md'],
  [...base, '--verdict', 'pass'], [...base, '--confirm', 'x'], [...base, '--artifact', 'shot.png'],
].map(args => [args] as const))('invalid report arguments %p fail locally with exit 2', async args => {
  expect((await call(args)).code).toBe(2);
  expect(server.requests).toHaveLength(0);
});

test('preflight names all invalid files and never uploads', async () => {
  const r = await call([...base, '--artifact', 'missing.md', '--artifact', 'bad.zip', '--artifact', 'over.pdf', '--artifact', 'other', '--title', '文件']);
  expect(r.code).toBe(1);
  for (const name of ['missing.md', 'over.pdf', 'other']) expect(r.stderr).toContain(name);
  expect(server.requests).toHaveLength(0);
});

test.each([
  ['--artifact', 'shot.png', '--artifact', './shot.png', '--title', '图'],
  ['--artifact', 'shot.png', '--artifact', 'other/shot.png', '--title', '图'],
  ['--artifact', 'shot.png', '--name', 'shot.png=verification-report.md', '--title', '图'],
  ['--artifact', 'shot.png', '--title', 'x'.repeat(81)],
].map(args => [args] as const))('invalid file sets %p are refused without requests', async args => {
  expect((await call([...base, ...args])).code).toBe(1);
  expect(server.requests).toHaveLength(0);
});

test.each([['.'], ['..']])('--name 起名 %p 本地就拒绝：URL 会把它当成路径段规整掉，按名字读不回来', async name => {
  for (const args of [
    [...base, '--artifact', 'shot.png', '--name', `shot.png=${name}`, '--title', '图'],
    ['report', '--verification', 'done', '--verdict', 'pass', '--conclusion', '通过', '--evidence', 'shot.png', '--name', `shot.png=${name}`],
  ]) {
    const r = await call(args);
    expect([args.join(' '), r.code]).toEqual([args.join(' '), 2]);
    expect(r.stderr).toContain(`文件名不能是 . 或 ..：${name}`);
  }
  expect(server.requests).toHaveLength(0);
});

test('reports stay markdown and at most 1 MiB', async () => {
  for (const report of ['shot.png', 'over.md']) {
    const r = await call(['report', '--verification', 'done', '--verdict', 'pass', '--conclusion', 'x', '--report', report]);
    expect(r.code).toBe(1);
  }
  expect(server.requests).toHaveLength(0);
});

test.each([403, 409, 422, 500, 404])('server refusal %s is preserved and never retried', async status => {
  server.set({ report: { status, code: 'report_closed', message: '回报已关闭' } });
  const r = await call(base);
  expect(r.code).toBe(1);
  expect(r.stderr).toContain('回报已关闭（report_closed）');
  expect(server.requests).toHaveLength(1);
});

test('missing route asks for a newer server without fallback', async () => {
  server.set({ agentRoutes: false });
  const r = await call(base);
  expect(r.code).toBe(1);
  expect(r.stderr).toContain('Server 版本较旧');
  expect(server.requests).toHaveLength(1);
});

test('session report preserves text and time; old servers need no report field', () => {
  expect(renderSession({ ...sessionOne, report: { conclusion: '  结论\n原文  ', at: '2026-11-07T00:00:00Z' } })).toContain('Reporter 的结论（2026-11-07T00:00:00Z）：\n  结论\n原文  \n');
  expect(renderSession(sessionOne)).not.toContain('Reporter 的结论');
  expect(renderSession({ ...sessionOne, report: null })).not.toContain('Reporter 的结论');
});

test('help documents report and omits retired commands', async () => {
  const r = await run(['--help'], {});
  for (const flag of ['development', 'verification', 'verdict', 'confirm', 'report', 'review-report', 'evidence', 'artifact', 'title', 'summary', 'session-title', 'name', 'conclusion']) expect(r.stdout).toContain(`--${flag}`);
  expect(r.stdout).toContain('Any file extension');
  for (const command of ['vibench handoff', 'vibench review submit', 'vibench artifact upload']) expect(r.stdout).not.toContain(command);
});

test('exact 1 MiB is uploaded; exact 50 MiB is metadata; summary has no content part', async () => {
  writeFileSync(join(work.path, 'boundary.md'), new Uint8Array(1024 * 1024));
  const r = await call(['report', '--verification', 'done', '--verdict', 'pass', '--conclusion', '通过', '--report', 'boundary.md', '--evidence', 'limit.pdf', '--summary', 'summary.md']);
  expect(r.code).toBe(0);
  expect(server.reports[0]!.parts).toHaveLength(1);
  expect(server.reports[0]!.parts[0]!.bytes.length).toBe(1024 * 1024);
});

test('20 evidence plus 20 artifacts are allowed independently; 21 in either group is refused', async () => {
  const evidence: string[] = [];
  const artifacts: string[] = [];
  for (let i = 0; i < 21; i++) {
    writeFileSync(join(work.path, `e${i}.png`), 'image');
    writeFileSync(join(work.path, `a${i}.html`), 'design');
    evidence.push('--evidence', `e${i}.png`);
    artifacts.push('--artifact', `a${i}.html`);
  }
  const args = ['report', '--verification', 'done', '--verdict', 'pass', '--conclusion', '通过', '--title', '图'];
  expect((await call([...args, ...evidence.slice(0, 40), ...artifacts.slice(0, 40)])).code).toBe(0);
  expect(server.reports[0]!.parts).toHaveLength(40);
  server.requests.length = 0;
  expect((await call([...args, ...evidence])).code).toBe(1);
  expect((await call([...args, '--report', 'report.md', ...artifacts])).code).toBe(1);
  expect(server.requests).toHaveLength(0);
});

test('every accepted extension uses path type, not the display name, including uppercase', async () => {
  const args = [...base, '--title', '类型'];
  for (const ext of Object.keys(MIME_BY_EXTENSION)) {
    const name = `file${ext.toUpperCase()}`;
    writeFileSync(join(work.path, name), ext);
    args.push('--artifact', name);
  }
  args.push('--name', 'file.PNG=无扩展名');
  expect((await call(args)).code).toBe(0);
  for (const part of server.reports[0]!.parts) {
    const ext = part.filename.slice(part.filename.lastIndexOf('.')).toLowerCase();
    expect(part.type.split(';')[0]).toBe(MIME_BY_EXTENSION[ext]!);
  }
});

test('Code Review without verification sends only its report and evidence', async () => {
  expect((await call(['report', '--verification', 'none', '--conclusion', '审查完毕', '--review-report', 'review.md', '--evidence', 'shot.png'])).code).toBe(0);
  const manifest = JSON.parse(server.reports[0]!.fields.manifest!);
  expect(manifest.development).toBeUndefined();
  expect(manifest.report).toBeUndefined();
  expect(manifest.reviewReport.name).toBe('review-report.md');
});

test('report preparation refuses files changed after capturing their bytes', async () => {
  const file = join(work.path, 'changing.md');
  writeFileSync(file, '# Before');
  const append = FormData.prototype.append;
  const capture = spyOn(FormData.prototype, 'append').mockImplementation(function (this: FormData, name: string, value: string | Blob, filename?: string) {
    Reflect.apply(append, this, filename === undefined ? [name, value] : [name, value, filename]);
    if (name === 'content') writeFileSync(file, '# Changed during preparation');
  });
  try {
    const command = parseArgs([...base, '--artifact', file, '--title', '文件']);
    if (command.kind !== 'report') throw new Error('expected report');
    await expect(reportForm(command)).rejects.toThrow('文件在准备提交时发生变化');
  } finally {
    capture.mockRestore();
  }
});

test('report upload bypasses proxy variables', async () => {
  const proxy = await recordingProxy();
  try {
    const r = await run(base, { ...sessionEnv(server.url), HTTP_PROXY: proxy.url, HTTPS_PROXY: proxy.url, NO_PROXY: '', no_proxy: '' });
    expect(r.code).toBe(0);
    expect(proxy.connections).toEqual([]);
  } finally {
    proxy.stop();
  }
});

test('repeated successful reports are separate requests, never automatic retries', async () => {
  expect((await call(base)).code).toBe(0);
  expect((await call(base)).code).toBe(0);
  expect(server.requests.map(r => r.path)).toEqual(['/agent/v1/reports', '/agent/v1/reports']);
});

test('issue requirements still support the older field and preserve whitespace', async () => {
  const { worktreeIssue } = await import('./support/fixtures.ts');
  const { extraRequirements, ...old } = worktreeIssue;
  expect(renderIssue({ ...old, acceptanceCriteria: '  legacy  ' })).toContain('  legacy  \n');
  expect(renderIssue({ ...old, extraRequirements: '  current  ', acceptanceCriteria: 'old' })).toContain('  current  \n');
});


test.each(['--evidence', '--artifact'])('unknown extensions and extensionless files pass %s preflight', async flag => {
  const names = ['bundle.zip', 'README', 'BUNDLE.ZIP', 'PAGE.HTML'];
  for (const name of names) writeFileSync(join(work.path, name), '<html>opaque bytes</html>');
  const args = ['report', '--verification', 'done', '--verdict', 'pass', '--conclusion', '通过', '--report', 'report.md', '--title', '文件'];
  for (const name of names) args.push(flag, name);
  expect((await call(args)).code).toBe(0);
  const parts = server.reports[0]!.parts.slice(1);
  // Bun's multipart parser re-infers octet-stream parts from their filename. Check
  // the outgoing form directly; the Server independently determines stored MIME.
  const command = parseArgs([...base, '--title', '文件', ...names.flatMap(name => ['--artifact', join(work.path, name)])]);
  if (command.kind !== 'report') throw new Error('expected report');
  const form = await reportForm(command);
  expect(form.getAll('content').map(part => (part as File).type.split(';')[0])).toEqual([
    'application/octet-stream', 'application/octet-stream', 'application/octet-stream', 'text/html',
  ]);
  expect(parts.map(part => Buffer.from(part.bytes).toString())).toEqual(names.map(() => '<html>opaque bytes</html>'));
});
