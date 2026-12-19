import type { AddProjectResponse } from '@vibench/http';
import { observeProjectGit } from './project-git.ts';
import { latestRevisionByProject } from './issues/changes.ts';
import { basename, join } from 'node:path';
import { and, eq, max } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { projects, deviceAccess, issues, sessions } from '../db/schema.ts';
import { AppError, commandFailed, invalidRequest } from '../errors.ts';
import type { DispatcherGateway } from '../gateway/gateway.ts';
import { newId } from '../ids.ts';
import type { DeviceService } from './devices.ts';
import { categoryCounts, seedCategories, listCategories } from './kanban/categories.ts';
import { requireProject } from './queries.ts';
import { asReplicaSessions } from '@vibench/sessions';
import { lastSessionUpdate, replicaOfSession } from './issue-sessions/facts.ts';
import { type ProjectSummaryView, type ProjectView, toProjectView } from './views.ts';

export interface AddProjectInput {
  /** An existing directory, on the dispatcher's machine. */
  path: string;
  name?: string;
  deviceId?: string;
}

export class ProjectService {
  syncRoots?: (id: string) => Promise<void>;
  private readonly db: Db;
  private readonly gateway: DispatcherGateway;
  private readonly devices: DeviceService;
  private readonly now: () => Date;

  constructor(db: Db, gateway: DispatcherGateway, devices: DeviceService, now: () => Date) {
    this.db = db;
    this.gateway = gateway;
    this.devices = devices;
    this.now = now;
  }

  list(): ProjectView[] {
    return this.db.select().from(projects).orderBy(projects.createdAt).all().map(toProjectView);
  }

  /**
   * The project list: every category of each project with its number of issues, and the latest
   * updatedAt of the project's issues and their own sessions (a side agent's is not one of them),
   * plus the latest createdAt of its issues. All projects together.
   */
  listSummaries(): ProjectSummaryView[] {
    const byProject = categoryCounts(this.db);
    const revisions = latestRevisionByProject(this.db);
    const activity = this.db
      .select({
        projectId: issues.projectId,
        session: lastSessionUpdate,
        created: max(issues.createdAt),
      })
      .from(issues)
      .leftJoin(sessions, and(eq(sessions.issueId, issues.id), eq(sessions.role, 'coding')))
      .leftJoin(asReplicaSessions, replicaOfSession)
      .groupBy(issues.projectId)
      .all();
    const latest = new Map(
      activity.map(({ projectId, session }) => {
        const revision = revisions.get(projectId)!;
        return [projectId, session !== null && session > revision ? session : revision];
      }),
    );
    // The left join repeats an issue per session, which does not change its createdAt maximum.
    const created = new Map(activity.map(({ projectId, created }) => [projectId, created]));
    return this.list().map((project) => ({
      ...project,
      categoryCounts: byProject.get(project.id) ?? [],
      lastActivityAt: latest.get(project.id) ?? null,
      lastIssueCreatedAt: created.get(project.id) ?? null,
    }));
  }

  get(projectId: string): ProjectView {
    return toProjectView(requireProject(this.db, projectId));
  }

  async refreshGit(projectId: string): Promise<ProjectView> {
    const project = requireProject(this.db, projectId);
    await observeProjectGit(this.db, this.gateway, project, this.now);
    return this.get(projectId);
  }

  assertRunnableOn(projectId: string, deviceId: string): void {
    const project = this.get(projectId);
    this.devices.pick(deviceId);
    if (project.deviceId === deviceId) return;
    const access = this.db
      .select()
      .from(deviceAccess)
      .where(
        and(
          eq(deviceAccess.subDeviceId, deviceId),
          eq(deviceAccess.masterDeviceId, project.deviceId),
          eq(deviceAccess.state, 'authorized'),
        ),
      )
      .get();
    if (!access) throw invalidRequest('此设备尚未获得项目主设备的授权');
  }

  listCategories(projectId: string) {
    return listCategories(this.db, projectId);
  }

  /** The dispatcher checks the path; use the repository root when available. */
  async add(input: AddProjectInput): Promise<AddProjectResponse> {
    const device = this.devices.pick(input.deviceId);
    const path = wholePath(input.path, device.home);
    const outcome = await this.gateway.sendCommand(device.id, 'repo.validate', { path });
    if (!outcome.ok) throw commandFailed(outcome.error);

    const { dir, gitRoot, currentBranch } = outcome.payload;
    const root = gitRoot ?? dir;
    if (broadPath(root, device.home)) {
      const message =
        root !== device.home
          ? `不能把整块磁盘或系统文件夹（${root}）作为项目：Agent 会有权限改动里面所有的文件。选一个具体的文件夹，例如 ~/Documents/周报。`
          : dir === root
            ? '不能把整个个人文件夹作为项目：Agent 会有权限改动里面所有的文件。选里面一个具体的文件夹，例如 ~/Documents/周报。'
            : '这个文件夹在 git 仓库 ~ 里，项目会建在仓库的根目录，也就是整个个人文件夹，所以不能添加。';
      throw new AppError(400, 'path_too_broad', message);
    }
    const existing = this.db
      .select()
      .from(projects)
      .where(and(eq(projects.deviceId, device.id), eq(projects.path, root)))
      .get();
    if (existing) throw new AppError(409, 'project_exists', `这个文件夹已经添加过了：${existing.name}`);

    const view = this.db.transaction((tx) => {
      const timestamp = this.now().toISOString();
      const row = tx
        .insert(projects)
        .values({
          id: newId('prj'),
          deviceId: device.id,
          name: input.name ?? basename(root),
          path: root,
          git: gitRoot === root,
          gitCheckedAt: timestamp,
          currentBranch,
          createdAt: timestamp,
        })
        .returning()
        .get();
      seedCategories(tx, row.id, timestamp);
      return toProjectView(row);
    });
    await this.syncRoots?.(device.id);
    return { project: view, dir };
  }
}

/** Both paths come from the device. Never resolve them on the Server. */
export function broadPath(saved: string, home: string | null): boolean {
  return saved === home || /^\/[^/]*$/.test(saved) || /^\/(Users|Volumes)\/[^/]+$/.test(saved);
}

/** ~/… from the home directory the device reported. */
function wholePath(path: string, home: string | null): string {
  if (path === '~' && home) return home;
  if (!path.startsWith('~/')) return path;
  if (!home) throw invalidRequest('还不知道这台设备的家目录，写完整的路径');
  return join(home, path.slice(2));
}
