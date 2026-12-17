import type { SessionEvent } from '../../runner.ts';
import type { QuotaObservation } from '../interface.ts';
import { finite, object, percentage, resetTime } from '../quota.ts';

export function readQuota(event: SessionEvent): QuotaObservation[] {
  return readWindows(event).filter((w): w is QuotaObservation => w.window !== null);
}

// Codex allows null limitId and duration. Such a window cannot be charted but its reset
// still controls when to continue. If both windows are full, wait until both are usable.
export function exhaustedWindow(event: SessionEvent) {
  const full = readWindows(event).filter((w) => w.status === 'rejected');
  return full.find((w) => !w.resetsAt) ?? full.sort((a, b) => Date.parse(b.resetsAt!) - Date.parse(a.resetsAt!))[0];
}

function readWindows(event: SessionEvent) {
  if (event.name !== 'session.message' || event.payload.message.method !== 'account/rateLimits/updated') return [];
  const limits = object(object(event.payload.message.params)?.rateLimits);
  if (!limits) return [];
  const windows: (Omit<QuotaObservation, 'window'> & { window: string | null })[] = [];
  for (const name of ['primary', 'secondary']) {
    const data = object(limits[name]);
    if (!data) continue;
    const duration = finite(data.windowDurationMins);
    const named =
      typeof limits.limitId === 'string' &&
      limits.limitId &&
      duration !== null &&
      duration > 0 &&
      Number.isInteger(duration);
    const usedPercent = percentage(data.usedPercent);
    const resetsAt = resetTime(data.resetsAt);
    if (usedPercent === null && resetsAt === null) continue;
    windows.push({
      window: named ? `${limits.limitId}:${duration}` : null,
      usedPercent,
      resetsAt,
      status: usedPercent !== null && usedPercent >= 100 ? 'rejected' : null,
    });
  }
  return windows;
}
