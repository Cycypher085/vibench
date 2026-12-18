import type { Coordinators } from '@vibench/coordinator';
import type { CoordinatorWorkReportResponse } from '@vibench/http';
import type { Tx } from '../../db/client.ts';
import { devices } from '../../db/schema.ts';
import { notFound } from '../../errors.ts';
import { readLabels } from './labels.ts';

export function readWorkReport(db: Tx, coordinators: Coordinators, id: string): CoordinatorWorkReportResponse {
  const report = coordinators.workReport(id);
  if (!report) throw notFound('Coordinator');
  const names = new Set<string>();
  for (const { name, hostname } of db.select({ name: devices.name, hostname: devices.hostname }).from(devices).all()) {
    names.add(name);
    if (hostname) names.add(hostname);
  }
  return { report, ...readLabels(db, id, report), checkNames: [...names] };
}
