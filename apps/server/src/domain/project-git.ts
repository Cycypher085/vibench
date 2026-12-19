import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { devices, projects } from '../db/schema.ts';
import { AppError, commandFailed } from '../errors.ts';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import type { ProjectRow } from './views.ts';

export function projectChanged() {
  return new AppError(409, 'project_changed', '项目的设备或目录已变化，请重新读取项目再开工');
}

export async function observeProjectGit(db: Db, gateway: DispatcherGateway, project: ProjectRow, now: () => Date) {
  const { id, deviceId, path } = project;
  const result = await gateway.sendCommand(deviceId, 'repo.validate', { path });
  if (!result.ok) throw commandFailed(result.error);
  if (result.payload.dir !== path) throw projectChanged();
  const git = result.payload.gitRoot === path;
  const updated = db
    .update(projects)
    .set({ git, gitCheckedAt: now().toISOString() })
    .where(and(eq(projects.id, id), eq(projects.deviceId, deviceId), eq(projects.path, path)))
    .returning({ id: projects.id })
    .get();
  if (!updated) throw projectChanged();
  return git;
}

export async function requireProjectGit(db: Db, gateway: DispatcherGateway, project: ProjectRow, now: () => Date) {
  if (await observeProjectGit(db, gateway, project, now)) return;
  const device = db.select().from(devices).where(eq(devices.id, project.deviceId)).get();
  const path = project.path.replaceAll("'", `'\\''`);
  throw new AppError(
    409,
    'project_not_git',
    `这个项目的文件夹不是 git 仓库，Issue 不能单独开会话。开一个 Coordinator，把这个 Issue 交给它做；想单独开会话，先在「${device?.name ?? project.deviceId}」的终端运行下面这条命令，再回来启动。\ngit init '${path}'`,
  );
}
