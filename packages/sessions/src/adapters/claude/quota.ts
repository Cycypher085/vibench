import type { SessionEvent } from '../../runner.ts';
import type { QuotaObservation } from '../interface.ts';
import type { DerivedView } from '../../items.ts';
import { finite, object, percentage, resetTime } from '../quota.ts';

/** One native parse shared by device quota and the KI-84 session snapshot. */
export function parseQuota(event: SessionEvent): { windows: QuotaObservation[]; rateLimit?: DerivedView['rateLimit'] } {
  if (event.name !== 'session.message' || event.payload.message.type !== 'rate_limit_event') return { windows: [] };
  const info = object(event.payload.message.rate_limit_info) ?? {};
  const window = typeof info.rateLimitType === 'string' ? info.rateLimitType : null;
  const unified = object(info.unifiedWindows) ?? {};
  const current = window ? object(unified[window]) : undefined;
  const status = typeof info.status === 'string' ? info.status : '';
  // Preserve existing session semantics: top-level utilization wins; reset is top-level only.
  const rateLimit = {
    status,
    window,
    resetsAt: resetTime(info.resetsAt),
    at: event.ts,
    utilization: finite(typeof info.utilization === 'number' ? info.utilization : current?.utilization),
  };
  const names = new Set(Object.keys(unified));
  if (window) names.add(window);
  const windows: QuotaObservation[] = [];
  for (const name of names) {
    const data = object(unified[name]);
    const selected = name === window;
    if (!data && !selected) continue;
    const utilization = data?.utilization ?? (selected ? info.utilization : undefined);
    const resetsAt = data?.resetsAt ?? (selected ? info.resetsAt : undefined);
    const observation = {
      window: name,
      status: selected ? status || null : null,
      usedPercent: percentage(utilization, 100),
      resetsAt: resetTime(resetsAt),
    };
    if (observation.status !== null || observation.usedPercent !== null || observation.resetsAt !== null)
      windows.push(observation);
  }
  return { windows, rateLimit };
}
export function readQuota(event: SessionEvent): QuotaObservation[] {
  return parseQuota(event).windows;
}
