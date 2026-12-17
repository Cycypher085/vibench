import type { Device, DeviceAgent, QuotaWindow } from '@/lib/api/types.ts';
import type { WorkerView } from '@/lib/coordinator-view.ts';
import { idle, worker, working } from '../coordinator/build.ts';
import type { DemoCoordinator } from '../coordinator/home-demo.ts';
import { callsCoordinator } from './coordinator-calls.ts';
import { coordinatorWorld } from './coordinators.ts';
import { agent, parts, quotaWindow } from './devices.ts';

// The quota button of the work page's head (kb/plans/2026-12-16-topbar-quota): the Coordinator of
// coordinator-calls.ts, with Workers on Codex too, on a device whose agents' numbers are those of the
// prototype's scenes. Times are from now: how old a number is, is worked out by the page.

const HOUR = 3600_000;
const from = (ms: number) => new Date(Date.now() + ms).toISOString();

/** A window with `left` percent left, heard of `age` ms ago, reset in `resets` ms. */
export function windowLeft(
  window: string,
  left: number,
  { age = 20_000, resets = 100 * HOUR, ...fields }: Partial<QuotaWindow> & { age?: number; resets?: number } = {},
): QuotaWindow {
  return quotaWindow({
    window,
    status: 'allowed',
    usedPercent: 100 - left,
    exhausted: left === 0,
    observedAt: from(-age),
    resetsAt: from(resets),
    ...fields,
  });
}

export const signedIn = (name: DeviceAgent['agent'], plan: string, windows: QuotaWindow[]) =>
  agent(name, { account: { label: 'r***@example.com', plan }, quota: { offline: false, windows } });

export const claudeLeft = (week = 59, fable = 67, options?: Parameters<typeof windowLeft>[2]) =>
  signedIn('claude', 'Claude Ultra', [
    windowLeft('seven_day', week, options),
    windowLeft('seven_day_overage_included', fable, options),
  ]);
export const codexLeft = (week = 65, options: Parameters<typeof windowLeft>[2] = { age: 120_000 }) =>
  signedIn('codex', 'prolite', [windowLeft('codex:10080', week, options)]);
export const agyLeft = (week = 77, hours = 96) =>
  signedIn('agy', 'Pro', [windowLeft('gemini-5h', hours), windowLeft('gemini-weekly', week)]);

const AT = '2026-12-16T09:40:00.000Z';
const CODEX_WORKER = { agent: 'codex', model: 'gpt-5.5-codex' } as const;

/** One of Claude's Workers on Fable, so that its own seven days count; two on Codex. */
export const bothAgents = (): WorkerView[] => [
  worker('test-lock-exec', working(AT), { role: 'execute', model: 'claude-fable-5-2' }),
  worker('agy-session-verify', idle(AT), { role: 'verify' }),
  worker('recap-exec', idle(AT), { role: 'execute', ...CODEX_WORKER }),
  worker('recap-verify', idle(AT), { role: 'verify', ...CODEX_WORKER }),
];
export const claudeOnly = () => bothAgents().slice(0, 2);
/** And one on Antigravity. */
export const threeAgents = (): WorkerView[] => [
  ...bothAgents(),
  worker('agy-docs', idle(AT), { role: 'execute', agent: 'agy', provider: null, model: 'gemini-3-pro' }),
];

export function quotaWorld({
  agents = [claudeLeft(), codexLeft()],
  workers = bothAgents(),
  device = {},
  defaults,
  balanceLowAt,
}: {
  agents?: DeviceAgent[];
  workers?: WorkerView[];
  device?: Partial<Device>;
  defaults?: DemoCoordinator['defaults'];
  balanceLowAt?: string;
} = {}) {
  const record = callsCoordinator();
  const demo = { ...record.demo, work: { ...record.demo.work, workers } };
  const held = coordinatorWorld({
    coordinators: [{ ...record, demo, ...(defaults && { defaults }) }],
    deviceDetails: { dev_local: parts({ agents }) },
    claudeApiCredentials: {
      configured: defaults !== undefined,
      keyPreview: null,
      unreadable: false,
      balanceLowAt: balanceLowAt ?? null,
      updatedAt: null,
    },
  });
  Object.assign(held.devices[0]!, device);
  return held;
}
