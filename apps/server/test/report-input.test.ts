import { createHash } from 'node:crypto';
import { describe, expect, it } from '@vibench/test-kit';
import { verifyReportFiles } from '../src/domain/issue-sessions/report-input.ts';
import type { DispatcherGateway } from '../src/gateway/gateway.ts';
import type { ReportInput } from '../src/domain/issue-sessions/reports.ts';
const file = { path: '/repo/result.md', name: 'result.md', size: 3, bytes: new TextEncoder().encode('abc'), sha256: createHash('sha256').update('abc').digest('hex'), modifiedAt: null };
const input: ReportInput = { development: 'none', verification: 'none', conclusion: '写好了', title: '结果', artifacts: [file] };
function gateway(result: unknown) {
  const calls: unknown[][] = [];
  return { calls, gateway: { sendCommand: async (...args: unknown[]) => { calls.push(args); return result; } } as unknown as DispatcherGateway };
}
describe('report file verification through Dispatcher', () => {
  it('rejects outside cwd before sending a command', async () => {
    const fake = gateway({ ok: true });
    await expect(verifyReportFiles(fake.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, { ...input, artifacts: [{ ...file, path: '/elsewhere/result.md' }] }, undefined)).rejects.toMatchObject({ code: 'invalid_report' });
    expect(fake.calls).toEqual([]);
  });
  it('verifies metadata and summary existence without reading host files', async () => {
    const fake = gateway({ ok: true, payload: { path: file.path, size: 3, sha256: file.sha256 } });
    await verifyReportFiles(fake.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, { ...input, summaryPath: 'result.md' }, undefined);
    expect(fake.calls).toEqual([['d', 'fs.stat', { path: file.path, hash: true }], ['d', 'fs.stat', { path: file.path }]]);
  });
  it('propagates unavailable files and refuses stale content', async () => {
    const missing = gateway({ ok: false, error: { code: 'path_not_found', message: '不存在' } });
    await expect(verifyReportFiles(missing.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, input, undefined)).rejects.toMatchObject({ code: 'path_not_found' });
    const changed = gateway({ ok: true, payload: { path: file.path, size: 4, sha256: file.sha256 } });
    await expect(verifyReportFiles(changed.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, input, undefined)).rejects.toMatchObject({ code: 'file_manifest_mismatch' });
  });
});

it('plan 和其他回报文件一样经 Dispatcher 核对真实路径、存在性和哈希', async () => {
  const planInput = { ...input, artifacts: [], plan: file };
  const good = gateway({ ok: true, payload: { path: file.path, size: file.size, sha256: file.sha256 } });
  await verifyReportFiles(good.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, planInput, undefined);
  expect(good.calls).toEqual([['d', 'fs.stat', { path: file.path, hash: true }]]);
  const missing = gateway({ ok: false, error: { code: 'path_not_found', message: '不存在' } });
  await expect(verifyReportFiles(missing.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, planInput, undefined)).rejects.toMatchObject({ code: 'path_not_found' });
  const changed = gateway({ ok: true, payload: { path: file.path, size: file.size, sha256: '0'.repeat(64) } });
  await expect(verifyReportFiles(changed.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, planInput, undefined)).rejects.toMatchObject({ status: 422, code: 'file_manifest_mismatch' });
  await expect(verifyReportFiles(good.gateway, { deviceId: 'd', cwd: '/repo', issueId: 'i' }, { ...planInput, plan: { ...file, path: '/other/plan.md' } }, undefined)).rejects.toMatchObject({ code: 'invalid_report' });
});
