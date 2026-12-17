import { posix } from 'node:path';
import { vibenchPaths } from '@vibench/home';
import { AppError } from '../../errors.ts';
import { vibenchHomeOf } from '../devices.ts';
import type { DeviceRow } from '../views.ts';

/** Only these device-local directories may supply a plan outside the session's cwd. */
export function planRoots(device: Pick<DeviceRow, 'home' | 'vibenchHome'> | undefined, issueId: string): string[] {
  if (!device) return [];
  const home = vibenchHomeOf(device);
  return [
    ...(home ? [posix.join(vibenchPaths(home).issues, issueId)] : []),
    ...(device.home ? [posix.join(device.home, '.claude', 'plans')] : []),
  ];
}

/** Lexical containment only; existence and file metadata are checked on the device. */
export function checkedPlanPath(cwd: string, given: string, roots: string[]): string {
  const path = posix.resolve(cwd, given);
  const allowed = [cwd, ...roots];
  if (given && !given.includes('\0') && allowed.some(root => {
    const relative = posix.relative(root, path);
    return relative !== '' && relative !== '..' && !relative.startsWith('../') && !posix.isAbsolute(relative);
  })) return path;
  throw new AppError(422, 'invalid_report', `plan 只能交这些目录里的文件：${allowed.join('、')}：${given}`);
}
