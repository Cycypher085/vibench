import type { ClaudeApiCredentialsView, CoordinatorDetail, CoordinatorPreference, Device } from './api/types.ts';
import { providerOf } from './claude-provider.ts';
import {
  agentPlan,
  agentShortName,
  noQuotaYet,
  quotaUpdated,
  quotaView,
  type QuotaWindowView,
  reportsQuota,
} from './devices.ts';

// What is left of the quota the Coordinator lives on, for the button in the work page's head and the panel it
// opens (kb/docs/coordinator/ui/02-work.md「额度」). Both come from here, so that the number on the button is
// the panel's row in bold. How one window is judged is `quotaView`'s, which the devices page shares.

/** One agent on the button. */
export interface QuotaReading {
  agent: string;
  name: string;
  /** `none`: no number that holds now. `api` is paid for by use, `poor` when its balance ran low last. */
  kind: 'ok' | 'low' | 'out' | 'none' | 'api' | 'poor';
  left: number | null;
  faded: boolean;
}

/** One agent in the panel. */
export interface QuotaAgent {
  agent: string;
  name: string;
  plan: string | null;
  state: { tone: 'low' | 'out'; text: string } | null;
  updated: string | null;
  who: string;
  /** What an old number leaves out. */
  missing: string | null;
  /** Said in place of the windows. */
  text: string | null;
  /** `shown`: the one on the button. */
  windows: (QuotaWindowView & { shown: boolean })[];
}

type AlertRule = Pick<NonNullable<CoordinatorPreference['quotaAlerts']>[number], 'agent' | 'below'>;

/** 「Claude 的 7 天额度低于 5%」, several with 、 between them. */
export function quotaAlertRules(rules: readonly AlertRule[]): string {
  return rules.map(({ agent, below }) => `${agentShortName(agent)} 的 7 天额度低于 ${below}%`).join('、');
}

/** What the switch does as it stands, in the row's menu, in the title menu and in what a failure says. */
export const quotaAlertsAct = (on: boolean) => (on ? '关闭额度提醒' : '打开额度提醒');

/** The switch as the Deck's row has it (`quotaAlerts`): null without a rule in the file, as there is nothing to turn off. */
export function quotaAlertsState({
  preference,
  features,
}: Pick<CoordinatorDetail['meta'], 'preference' | 'features'>): 'on' | 'off' | null {
  if (!preference?.quotaAlerts?.length) return null;
  return features.quota_alerts ? 'on' : 'off';
}

export interface CoordinatorQuota {
  device: string;
  offline: boolean;
  readings: QuotaReading[];
  /** The readings for a screen reader, paleness and colour in words. */
  spoken: string;
  agents: QuotaAgent[];
}

interface Use {
  worker: boolean;
  api: boolean;
  model: string | null;
}

/** The Router and the Workers not archived, by agent; the Router's first. */
function uses({ router, meta }: Pick<CoordinatorDetail, 'router' | 'meta'>, workers: CoordinatorDetail['workers']) {
  const found = new Map<string, Use[]>();
  const add = (worker: boolean, agent: string, provider: string | null | undefined, model: string | null) => {
    if (!reportsQuota(agent)) return;
    const api = providerOf({ agent, provider } as Parameters<typeof providerOf>[0]) === 'api';
    found.set(agent, [...(found.get(agent) ?? []), { worker, api, model }]);
  };
  // A session says its agent and model as it was opened with; the provider only the defaults say.
  const choice = router.session?.choice ?? meta.defaults.router;
  add(false, choice.agent, meta.defaults.router.provider, choice.model);
  for (const worker of workers)
    if (worker.status !== 'archived') add(true, worker.agent, worker.provider, worker.model);
  return found;
}

/** Null when there is nothing to show: the Coordinator ended, its device is not read yet. */
export function coordinatorQuota(
  detail: Pick<CoordinatorDetail, 'router' | 'meta' | 'workers'>,
  {
    device,
    credentials,
    ended,
    now,
  }: { device: Device | undefined; credentials?: ClaudeApiCredentialsView; ended: boolean; now: number },
): CoordinatorQuota | null {
  if (ended || !device) return null;
  const used = uses(detail, detail.workers);
  if (!used.size) return null;
  const offline = !device.online;
  const both = [...used].map(([agent, by]) =>
    agentQuota(agent, by, { device, offline, balanceLow: !!credentials?.balanceLowAt, now }),
  );
  const others = device.agents
    .filter((held) => reportsQuota(held.agent) && held.installed && held.authenticated && !used.has(held.agent))
    .map((held) => agentQuota(held.agent, [], { device, offline, balanceLow: false, now }).panel);
  return {
    device: device.name,
    offline,
    readings: both.map((each) => each.reading),
    spoken: `剩余额度${offline ? `（${device.name} 离线）` : ''}：${both.map((each) => each.spoken).join('，')}`,
    agents: [...both.map((each) => each.panel), ...others],
  };
}

const STATES = {
  low: { tone: 'low', text: '快用完' },
  out: { tone: 'out', text: '用完了' },
  poor: { tone: 'low', text: '余额不足' },
} as const;

function agentQuota(
  agent: string,
  by: Use[],
  { device, offline, balanceLow, now }: { device: Device; offline: boolean; balanceLow: boolean; now: number },
): { reading: QuotaReading; spoken: string; panel: QuotaAgent } {
  const name = agentShortName(agent);
  // The plan's quota is what runs out: the API counts only when nothing here uses the plan.
  const onPlan = by.filter((use) => !use.api);
  if (by.length && !onPlan.length) {
    const kind = balanceLow ? 'poor' : 'api';
    return {
      reading: { agent, name, kind, left: null, faded: false },
      spoken: `${name} API${balanceLow ? ' 余额不足' : ''}`,
      panel: {
        agent,
        name,
        plan: 'API',
        state: balanceLow ? STATES.poor : null,
        updated: null,
        who: `${sessions(by)}在用`,
        missing: null,
        text: `按量计费，没有订阅额度${balanceLow ? '。最近一次调用返回余额不足' : ''}`,
        windows: [],
      },
    };
  }
  const held = device.agents.find((each) => each.agent === agent);
  const view = quotaView({ agent, quota: { offline, windows: held?.quota.windows ?? [] } }, now);
  const counted = view.windows.filter((window) => window.state === 'known' && applies(window, onPlan));
  const tightest = counted.reduce<QuotaWindowView | null>(
    (least, window) => (least === null || window.left! < least.left! ? window : least),
    null,
  );
  // A warning of any window that counts is the agent's, also when another has less left.
  const warned = counted.some((window) => window.level === 'low');
  const kind = !tightest ? 'none' : tightest.level === 'out' ? 'out' : warned ? 'low' : 'ok';
  const onApi = by.filter((use) => use.api);
  const age = tightest?.old || offline ? tightest && quotaUpdated(tightest.observedAt!, now, offline) : null;
  const about = [kind === 'low' || kind === 'out' ? STATES[kind].text : null, age].filter(Boolean).join('，');
  return {
    reading: {
      agent,
      name,
      kind,
      left: tightest?.left ?? null,
      faded: !!tightest && (offline || (tightest.old && kind === 'ok')),
    },
    spoken: tightest ? `${name} ${tightest.left}%${about && `（${about}）`}` : `${name} 没有数据`,
    panel: {
      agent,
      name,
      plan: (held && agentPlan(held)) ?? null,
      state: kind === 'low' || kind === 'out' ? STATES[kind] : null,
      updated: view.observedAt && quotaUpdated(view.observedAt, now, offline),
      who: by.length
        ? `${sessions(onPlan)}在用${onApi.length ? `，另有 ${sessions(onApi)}用 Claude API` : ''}`
        : '这个 Coordinator 没有在用',
      missing:
        view.old && !offline && kind !== 'out' && view.windows.some((window) => window.state === 'known')
          ? '这之后在别处（如终端）用掉的没算进来，实际可能更少'
          : null,
      text: view.kind === 'empty' ? noQuotaYet(agent) : null,
      windows: view.windows.map((window) => ({ ...window, shown: by.length > 0 && window === tightest })),
    },
  };
}

/** A model's own window counts only while a session here runs on that model. */
function applies(window: QuotaWindowView, by: Use[]): boolean {
  return window.model === null || by.some((use) => use.model?.toLowerCase().includes(window.model!));
}

/** "Coordinator 和 11 个 Worker ", for the verb after it. */
function sessions(by: Use[]): string {
  const workers = by.filter((use) => use.worker).length;
  return [by.length > workers && 'Coordinator', workers > 0 && `${workers} 个 Worker`].filter(Boolean).join(' 和 ') + ' ';
}
