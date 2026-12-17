import type { SessionEvent } from '../../runner.ts';
import type { QuotaObservation } from '../interface.ts';
import { object, percentage } from '../quota.ts';
export function readQuota(event: SessionEvent): QuotaObservation[] {
  if (event.name !== 'session.message' || event.payload.message.method !== 'vibench/agyUsage') return [];
  const buckets = object(event.payload.message.params)?.buckets;
  if (!Array.isArray(buckets)) return [];
  const windows: QuotaObservation[] = [];
  for (const bucket of buckets) {
    const window = bucket?.id;
    if (window !== 'gemini-5h' && window !== 'gemini-weekly') continue;
    const remaining = percentage(bucket.remaining_fraction, 100);
    if (remaining === null) continue;
    const time = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN;
    windows.push({
      window,
      status: remaining === 0 ? 'rejected' : null,
      usedPercent: percentage(100 - remaining),
      resetsAt: Number.isFinite(time) ? new Date(time).toISOString() : null,
    });
  }
  return windows;
}
