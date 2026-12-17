import { eq, sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { devices, projects } from '../../db/schema.ts';
import { notFound } from '../../errors.ts';
import { toProjectView } from '../views.ts';

export function projectDirectory(tx: Tx, id?: string) {
  return tx
    .select({ project: projects, deviceName: devices.name })
    .from(projects)
    .innerJoin(devices, eq(devices.id, projects.deviceId))
    .where(id === undefined ? undefined : eq(projects.id, id))
    .orderBy(projects.createdAt, sql`projects.rowid`)
    .all()
    .map(({ project, deviceName }) => ({ ...toProjectView(project), deviceName }));
}

export function scopeOf(tx: Tx, id?: string) {
  if (id === undefined) return null;
  const scope = projectDirectory(tx, id)[0];
  if (!scope) throw notFound('项目');
  return scope;
}
