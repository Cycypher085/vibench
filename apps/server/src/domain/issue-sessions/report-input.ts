import { posix } from 'node:path';
import { AppError, commandFailed } from '../../errors.ts';
import type { DispatcherGateway } from '../../gateway/gateway.ts';
import type { ReportInput } from './reports.ts';
import { checkedPlanPath, planRoots } from './plan-files.ts';
import type { DeviceRow } from '../views.ts';

/** Check files on the session's device, never on the Server's filesystem. Stage only after this and a fresh ownership check. */
export async function verifyReportFiles(gateway: DispatcherGateway, subject: { deviceId: string; cwd: string; issueId: string }, input: ReportInput, device: Pick<DeviceRow, 'home' | 'vibenchHome'> | undefined): Promise<void> {
  const files = [input.report, input.reviewReport, input.plan, ...(input.evidence ?? []), ...(input.artifacts ?? [])].filter(file => file !== undefined);
  const roots = planRoots(device, subject.issueId);
  const paths = files.map(file => file === input.plan ? checkedPlanPath(subject.cwd, file.path, roots) : checkedPath(subject.cwd, file.path));
  const summary = input.summaryPath === undefined ? undefined : checkedPath(subject.cwd, input.summaryPath);
  for (const [index, file] of files.entries()) {
    const path = paths[index]!;
    const result = await gateway.sendCommand(subject.deviceId, 'fs.stat', { path, hash: true });
    if (!result.ok) throw commandFailed(result.error);
    if (result.payload.path !== path || result.payload.size !== file.size || result.payload.sha256 !== file.sha256 || (file.modifiedAt !== null && result.payload.modifiedAt !== file.modifiedAt))
      throw new AppError(422, 'file_manifest_mismatch', `文件已改变，请重新读取后回报：${path}`);
  }
  if (summary !== undefined) {
    const result = await gateway.sendCommand(subject.deviceId, 'fs.stat', { path: summary });
    if (!result.ok) throw commandFailed(result.error);
    if (result.payload.path !== summary) throw new AppError(422, 'file_manifest_mismatch', `总结文件路径不一致：${summary}`);
  }
}

function checkedPath(cwd: string, given: string): string {
  const path = posix.resolve(cwd, given);
  const relative = posix.relative(cwd, path);
  if (!given || given.includes('\0') || !relative || relative === '..' || relative.startsWith('../') || posix.isAbsolute(relative))
    throw new AppError(422, 'invalid_report', `只能交工作目录 ${cwd} 里的文件：${given}`);
  return path;
}
