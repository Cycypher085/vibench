import { cpSync, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { AdminContext } from './context.ts';
import { plistValue } from './services.ts';

function version(app: string): string | undefined {
  return plistValue(join(app, 'Contents/Info.plist'), 'CFBundleVersion');
}

/** Keep the installed copy (and its grants) on an ordinary CLI-only update. */
function unchanged(ctx: AdminContext, source: string, build: string): boolean {
  const app = ctx.paths.app;
  if (version(app) !== build || !existsSync(join(app, 'Contents/MacOS/Vibench'))) return false;
  const installed = ctx.system.signature(app);
  const incoming = ctx.system.signature(source);
  return (
    !installed.invalid &&
    !!installed.signature &&
    !!incoming.signature &&
    installed.signature.identifier === incoming.signature.identifier &&
    installed.signature.teamId === incoming.signature.teamId
  );
}

/** setup and switchTo already hold the home lock. current points at the desired version,
 * including during recovery. Stage beside the destination, outside the signed bundle. */
export function installApp(ctx: AdminContext): void {
  const { current, app } = ctx.paths;
  const source = join(current, 'app/Vibench.app');
  const staged = app + '.installing';
  const previous = app + '.previous';
  const remove = (file: string) => rmSync(file, { recursive: true, force: true });
  if (!existsSync(app) && existsSync(previous)) renameSync(previous, app);
  remove(previous);
  remove(staged);
  if (!existsSync(join(current, 'app'))) {
    // A rollback to a pre-App release also restores the old launch program.
    remove(app);
    return;
  }
  const build = version(source);
  if (!build || !(statSync(join(source, 'Contents/MacOS/Vibench')).mode & 0o111))
    throw new Error(`无法安装 ${source}，缺少版本号或可执行程序。`);
  if (unchanged(ctx, source, build)) return;
  try {
    cpSync(source, staged, { recursive: true });
    if (existsSync(app)) renameSync(app, previous);
    renameSync(staged, app);
  } finally {
    if (!existsSync(app) && existsSync(previous)) renameSync(previous, app);
    remove(staged);
  }
  remove(previous);
}
