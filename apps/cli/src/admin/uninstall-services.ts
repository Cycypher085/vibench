import { realpathSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AdminContext } from './context.ts';
import { LABELS, PROBE_LABEL, plistPath, removePlist, type ServiceName } from './launchd.ts';
import { info, identity, ownedFile, printable } from './uninstall-shared.ts';

type Name = ServiceName | 'probe';
const labelOf = (name: Name) => (name === 'probe' ? PROBE_LABEL : LABELS[name]);

function inspect(ctx: AdminContext, name: Name, host: boolean) {
  const label = labelOf(name);
  const path = plistPath(ctx.osHome, label);
  const printed = ctx.launchctl.print(label);
  const stat = info(path);
  const refuse = () => new Error('无法确认任务归属，请核对 launchctl print 和 ' + path);
  if (printed && name === 'probe') throw new Error('权限探测任务仍在运行，请等待结束后重试');
  if (!stat) {
    if (printed) throw refuse();
    return { name, path, loaded: false, key: '' };
  }
  if (!ownedFile(stat) || realpathSync.native(path) !== path) throw refuse();
  const result = Bun.spawnSync(['/usr/bin/plutil', '-convert', 'json', '-o', '-', path], { stderr: 'ignore' });
  if (result.exitCode !== 0) throw refuse();
  const plist = JSON.parse(result.stdout.toString());
  const app = join(ctx.paths.app, 'Contents/MacOS/Vibench');
  const args = plist?.ProgramArguments;
  const same = (expected: string[]) => JSON.stringify(args) === JSON.stringify(expected);
  const valid =
    name === 'probe'
      ? same([app, 'permission-probe'])
      : !host
        ? same([ctx.paths.dispatcherBin])
        : same([ctx.paths.cli, 'service-run', name]) || (name === 'dispatcher' && same([app, 'dispatcher']));
  const env = plist?.EnvironmentVariables;
  if (
    !valid ||
    plist.Label !== label ||
    plist.Program !== undefined ||
    env?.HOME !== ctx.osHome ||
    (env.VIBENCH_HOME ?? join(ctx.osHome, '.vibench')) !== ctx.home ||
    (host && plist.WorkingDirectory !== ctx.home)
  )
    throw refuse();
  if (
    printed &&
    (printed.path !== path ||
      printed.program !== args[0] ||
      !same(printed.args ?? []) ||
      printed.osHome !== ctx.osHome ||
      printed.root !== env.VIBENCH_HOME)
  )
    throw refuse();
  const key = identity(stat) + '/' + Bun.hash(readFileSync(path)).toString();
  return { name, path, loaded: !!printed, key };
}

export function inspectJobs(ctx: AdminContext, host: boolean) {
  const names: Name[] = host ? ['dispatcher', 'server', 'probe'] : ['dispatcher'];
  const jobs = names.map((name) => inspect(ctx, name, host));
  if (!host && !jobs[0]?.key)
    throw new Error('独立子设备缺少安装证据，请检查 ' + plistPath(ctx.osHome, LABELS.dispatcher) + ' 或重新安装');
  return jobs;
}

type Jobs = ReturnType<typeof inspectJobs>;
function verify(ctx: AdminContext, job: Jobs[number], host: boolean, loaded: boolean) {
  const now = inspect(ctx, job.name, host);
  if (now.key !== job.key || now.loaded !== loaded) throw new Error('服务状态或文件有变化，请重新预览 ' + job.path);
}

// Keep the plist until selected shared actions succeed. An independent device needs it as evidence on retry.
export async function stopJobs(ctx: AdminContext, jobs: Jobs, host: boolean) {
  for (const job of jobs) {
    if (!job.loaded || job.name === 'probe') continue;
    verify(ctx, job, host, true);
    ctx.io.out('等待退出　' + labelOf(job.name) + '\n');
    await ctx.services.stop(job.name);
    verify(ctx, job, host, false);
    ctx.io.out('已停止　' + labelOf(job.name) + '\n');
  }
}

export function removeJobs(ctx: AdminContext, jobs: Jobs, host: boolean) {
  for (const job of jobs) {
    verify(ctx, job, host, false);
    if (!job.key) continue;
    // The standalone installer only bootstraps. A persistent disable would break the next install.
    if (host && job.name !== 'probe') ctx.launchctl.disable(labelOf(job.name));
    verify(ctx, job, host, false);
    removePlist(job.path);
    ctx.io.out('已删除　' + printable(job.path) + '\n');
  }
  verifyGone(ctx, jobs);
}

export function verifyGone(ctx: AdminContext, jobs: Jobs) {
  for (const job of jobs)
    if (info(job.path) || ctx.launchctl.print(labelOf(job.name)))
      throw new Error('仍有任务或自启文件，请手动核对 ' + job.path);
}
