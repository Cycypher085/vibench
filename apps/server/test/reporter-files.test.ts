import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { sessions, files as fileRows, sessionReports } from '../src/db/schema.ts';
import { submissionsOf } from '../src/domain/issue-sessions/submissions.ts';
import { appliedReport, turnEnded } from './support/applied-report.ts';
import { startTestServer, startSession, type TestServer } from './support/harness.ts';
import type { VerificationSubmission, AgentFileEntry } from '@vibench/http';
const MB = 1024 * 1024;
function entry(path: string, bytes: Uint8Array): AgentFileEntry {
  return { path, name: path.split('/').at(-1)!, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: '2026-10-27T00:00:00.000Z' };
}
function submission(files: Array<{ path: string; bytes: Uint8Array }> = [], verdict = 'pass') {
  const report = { path: '/tmp/report.md', bytes: new TextEncoder().encode('# Checked\nAll requirements checked.') };
  const manifest = { report: entry(report.path, report.bytes), files: files.map(f => entry(f.path, f.bytes)) };
  const body = new FormData(); body.set('verdict', verdict); body.set('manifest', JSON.stringify(manifest));
  for (const f of [report, ...files]) if (f.bytes.length <= MB) body.append('content', new Blob([Buffer.from(f.bytes)]), f.path);
  return { body, manifest };
}
/** Read-side fixture: apply a validated report directly; HTTP validation lives in reporter-api. */
async function postSubmission(server: TestServer, sessionId: string, body: FormData) {
  const db = server.runtime.db;
  const manifest = JSON.parse(String(body.get('manifest')));
  const content = new Map<string, Buffer>();
  for (const part of body.getAll('content')) if (typeof part !== 'string') content.set(part.name, Buffer.from(await part.arrayBuffer()));
  const file = (entry: AgentFileEntry) => ({ ...entry, bytes: content.get(entry.path) ?? null });
  db.update(sessions).set({ cwd: '/tmp' }).where(eq(sessions.id, sessionId)).run();
  await turnEnded(server, sessionId);
  appliedReport(server, sessionId, { development: 'done', verification: 'done', verdict: body.get('verdict') as 'pass', conclusion: '已验证', report: file(manifest.report), evidence: manifest.files.map(file) });
  const subject = db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
  const verification = submissionsOf(db, subject.issueId).filter((each): each is VerificationSubmission => each.kind === 'verification').at(-1)!;
  return { status: 200, body: { verification } };
}
async function selfRun() {
  const server = await startTestServer();
  return { server, ...await startSession(server, { verificationMode: 'off', planMode: false }) };
}
function fileUrl(issueId: string, ref: { id: string }) {
  return `/api/issues/${issueId}/files/${ref.id}`;
}
describe('存储与读取（PRD 2、3、4、8）', () => {
  it('报告和两张小图存字节，大图只存路径；删除小图不影响快照', async () => {
    const run = await selfRun();
    const files = [1, 2, MB + 1].map((n, i) => ({ path: `/tmp/${i}.png`, bytes: new Uint8Array(n).fill(i + 1) }));
    const res = await postSubmission(run.server, run.sessionId, submission(files).body);
    expect(res.status).toBe(200);
    expect(res.body.verification.files.map((f: any) => f.stored)).toEqual([true, true, false]);
    const rows = run.server.runtime.db.select().from(fileRows).all();
    expect(rows.map(f => f.bytes === null)).toEqual([false, false, false, true]);
    const url = fileUrl(run.issue.id, res.body.verification.files[0]!);
    expect((await run.server.api.get(`${url}/state`)).body.state).toBe('stored');
    const read = await fetch(run.server.url + url, { headers: run.server.api.headers() });
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(files[0]!.bytes);
    expect(run.dispatcher.commandsNamed('fs.readBytes')).toHaveLength(0);
  });
  it.each(['html', 'svg'])('%s 允许隔离脚本与本站嵌入', async (extension) => {
    const run = await selfRun();
    const res = await postSubmission(run.server, run.sessionId, submission([{ path: `/tmp/page.${extension}`, bytes: new TextEncoder().encode('<script>42</script>') }]).body);
    expect(res.status).toBe(200);
    const read = await fetch(run.server.url + fileUrl(run.issue.id, res.body.verification.files[0]!), { headers: run.server.api.headers() });
    expect(read.headers.get('content-security-policy')).toBe("sandbox allow-scripts; frame-ancestors 'self'");
    expect(read.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });
});

import { FileServer } from '../src/domain/file-serving.ts';

describe('设备文件读取与取消', () => {
  async function remote() {
    const run = await selfRun();
    const bytes = new Uint8Array(MB + 17).fill(7);
    run.dispatcher.files.set('/tmp/big.png', { bytes, modifiedAt: '2026-10-27T00:00:00.000Z' });
    const res = await postSubmission(run.server, run.sessionId, submission([{ path: '/tmp/big.png', bytes }]).body);
    expect(res.status).toBe(200);
    const ref = res.body.verification.files[0]!;
    return { ...run, bytes, ref, url: fileUrl(run.issue.id, ref) };
  }
  it('原文件相同、改变、删除、设备离线；返回当前内容和明确状态', async () => {
    const run = await remote();
    expect((await run.server.api.get(`${run.url}/state`)).body.state).toBe('same');
    const read = () => fetch(run.server.url + run.url, { headers: run.server.api.headers() });
    expect(new Uint8Array(await (await read()).arrayBuffer())).toEqual(run.bytes);
    run.dispatcher.files.set('/tmp/big.png', { bytes: new Uint8Array([9, 8]), modifiedAt: '2026-10-27T01:00:00.000Z' });
    expect((await run.server.api.get(`${run.url}/state`)).body.state).toBe('changed');
    const changed = await read();
    expect(changed.headers.get('x-file-changed')).toBe('1');
    expect(new Uint8Array(await changed.arrayBuffer())).toEqual(new Uint8Array([9, 8]));
    run.dispatcher.files.delete('/tmp/big.png');
    expect((await run.server.api.get(`${run.url}/state`)).body.state).toBe('gone');
    const gone = await read();
    expect([gone.status, ((await gone.json()) as { error: { code: string } }).error.code]).toEqual([410, 'file_gone']);
    await run.dispatcher.close();
    expect((await run.server.api.get(`${run.url}/state`)).body.state).toBe('offline');
    expect((await read()).status).toBe(503);
  });
  it('Range、后缀、越界和 304；不允许换 Issue 或按任意路径读', async () => {
    const run = await remote();
    const read = (extra: Record<string, string>) => fetch(run.server.url + run.url, { headers: { ...run.server.api.headers(), ...extra } });
    const partial = await read({ Range: 'bytes=3-9' });
    expect(partial.status).toBe(206);
    expect(partial.headers.get('x-vibench-api-version')).toBe(String(API_VERSION));
    expect(partial.headers.get('x-vibench-tunnel-version')).toBe(String(TUNNEL_VERSION));
    expect(partial.headers.get('content-range')).toBe(`bytes 3-9/${run.bytes.length}`);
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(run.bytes.slice(3, 10));
    const suffix = await read({ Range: 'bytes=-5' });
    expect((await suffix.arrayBuffer()).byteLength).toBe(5);
    expect((await read({ Range: 'bytes=99999999-' })).status).toBe(416);
    expect((await read({ Range: 'bytes=0-1,3-4' })).status).toBe(416);
    const count = run.dispatcher.commandsNamed('fs.readBytes').length;
    expect((await read({ 'If-None-Match': `"${entry('/tmp/big.png', run.bytes).sha256}"` })).status).toBe(304);
    expect(run.dispatcher.commandsNamed('fs.readBytes')).toHaveLength(count);
    expect((await run.server.api.get(run.url.replace(run.issue.id, 'iss_wrong'))).status).toBe(404);
    expect((await run.server.api.get(`/api/issues/${run.issue.id}/files/fil_missing`)).body.error.code).toBe('not_found');
  });
  it('三块文件读取第一块后取消，只发出一次 fs.readBytes', async () => {
    const run = await remote();
    const bytes = new Uint8Array(9 * MB).fill(1);
    run.dispatcher.files.set('/tmp/big.png', { bytes, modifiedAt: '2026-10-27T01:00:00.000Z' });
    const service = new FileServer(run.server.runtime.db, run.server.runtime.gateway, { info() {}, warn() {}, error() {} });
    const response = await service.serve({ issueId: run.issue.id, fileId: run.ref.id });
    const reader = response.body!.getReader();
    expect((await reader.read()).value!.length).toBe(4 * MB);
    await reader.cancel();
    expect(run.dispatcher.commandsNamed('fs.readBytes')).toHaveLength(1);
  });
});

describe('读取失败', () => {
  it('设备返回无法读取，状态保留原始消息；文件读取中改变则中止并记 warn', async () => {
    const run = await selfRun();
    const data = submission();
    const bytes = new Uint8Array(5 * MB);
    data.manifest.files = [entry('/tmp/changing.log', bytes)];
    data.body.set('manifest', JSON.stringify(data.manifest));
    const res = await postSubmission(run.server, run.sessionId, data.body);
    const ref = res.body.verification.files[0]!;
    const address = { issueId: run.issue.id, fileId: ref.id };
    const warnings: unknown[] = [];
    const service = new FileServer(run.server.runtime.db, run.server.runtime.gateway, { info() {}, error() {}, warn(...args: unknown[]) { warnings.push(args); } });
    run.dispatcher.on('fs.stat', c => ({ kind: 'result', name: c.name, ok: false, error: { code: 'not_a_file', message: 'Not a file', detail: '原始设备错误' } }));
    expect(await service.state(address)).toMatchObject({ state: 'unreadable', message: '原始设备错误' });
    await expect(service.serve(address)).rejects.toMatchObject({ code: 'file_unreadable' });
    run.dispatcher.on('fs.stat', c => ({ kind: 'result', name: c.name, ok: true, payload: { path: c.payload.path, size: bytes.length, modifiedAt: '2026-10-27T00:00:00.000Z', sha256: data.manifest.files[0]!.sha256 } }));
    run.dispatcher.files.set('/tmp/changing.log', { bytes, modifiedAt: '2026-10-27T01:00:00.000Z' });
    const response = await service.serve(address);
    await expect(response.arrayBuffer()).rejects.toThrow('读取过程中');
    expect(warnings).toHaveLength(1);
  });
});
