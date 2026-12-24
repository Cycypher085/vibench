// One macOS permission as the row in 设置向导 and on the device page shows it
// (kb/plans/2026-12-17-onboarding/setup-guide.md「一项授权的状态」, permissions.md).
// The device reports only what macOS says; waiting, late, unavailable and 点过了 belong to the open session,
// 不适用 to who holds the permission.

import type {
  DevicePermissionId,
  DevicePermissionOutcome,
  DevicePermissionReport,
  DevicePermissionRequestMode,
  DevicePermissionStatus,
} from '@/lib/api/types.ts';

/** One row each; automation is two permissions of macOS behind one row. */
export const PERMISSION_IDS = [
  'full_disk_access',
  'accessibility',
  'screen_recording',
  'automation',
  'local_network',
  'developer_tools',
] as const;
export type PermissionId = (typeof PERMISSION_IDS)[number];

/** Maps every protocol permission ID to its Web panel row; tested against @vibench/protocol. */
export const PROTOCOL_TO_ROW: Record<DevicePermissionId, PermissionId> = {
  full_disk_access: 'full_disk_access',
  accessibility: 'accessibility',
  screen_recording: 'screen_recording',
  automation_system_events: 'automation',
  automation_finder: 'automation',
  local_network: 'local_network',
  developer_tools: 'developer_tools',
};

/** How often the panel re-checks while waiting for one permission (P4). */
export const PERMISSION_POLL_MS = 2_000;
/** How long the panel waits before giving up and returning to manual instructions (P4). */
export const PERMISSION_WAIT_MS = 120_000;

export interface PermissionRequestError {
  id: PermissionId;
  code: string;
  message: string;
  /** True when the request may already have opened a prompt on the Mac (R5). */
  uncertain: boolean;
}

/** What the user did on this page; survives remounts (R9) via permissionAsksStore. */
export interface PermissionAsks {
  /**
   * The one opened and not yet seen granted, with when; opening another that can be looked up takes its place.
   * refused: it was already refused when opened, so its switch in System Settings is waited for.
   */
  waiting: { id: PermissionId; since: number; refused?: boolean } | null;
  /** Opened, and nothing seen before the deadline. */
  late: readonly PermissionId[];
  /** Opened, for one macOS does not let anyone look up. */
  asked: readonly PermissionId[];
  /** Refused by a locked screen when opened. */
  locked: PermissionId | null;
  /** Report checkedAt when locked was observed, so locked shows immediately before the next check. */
  lockedAt?: string | null;
  /** Local network had no LAN router when asked. */
  unavailable: PermissionId | null;
  /** Screen recording just turned granted while waiting; a follow-up capture prompt was requested. */
  screenFollowUp: boolean;
  /** A request call is currently in flight. */
  requesting: PermissionId | null;
  /** Last request error, if any. */
  error: PermissionRequestError | null;
}

export const NO_ASKS: PermissionAsks = {
  waiting: null,
  late: [],
  asked: [],
  locked: null,
  lockedAt: null,
  unavailable: null,
  screenFollowUp: false,
  requesting: null,
  error: null,
};

export type PermissionState =
  | 'off'
  | 'wait'
  | 'on'
  | 'late'
  | 'locked'
  | 'unavailable'
  | 'denied'
  | 'na'
  | 'unknown'
  | 'asked';

const VIBENCH = 'dev.vibench.host';
const AUTOMATION_IDS: readonly DevicePermissionId[] = ['automation_finder', 'automation_system_events'];

function rawStatus(id: DevicePermissionId, report: DevicePermissionReport): DevicePermissionStatus {
  return report.items.find((item) => item.id === id)?.status ?? 'unknown';
}

/**
 * Row status from the device's report.
 * Automation merges Finder + System Events: both granted -> granted; either denied -> denied;
 * otherwise (including unknown when the target is not running) -> not_determined.
 */
export function permissionRowStatus(id: PermissionId, report: DevicePermissionReport): DevicePermissionStatus {
  if (id !== 'automation') return rawStatus(id, report);
  const statuses = AUTOMATION_IDS.map((target) => rawStatus(target, report));
  if (statuses.every((s) => s === 'granted')) return 'granted';
  if (statuses.some((s) => s === 'denied')) return 'denied';
  return 'not_determined';
}

/** macOS does not say whether it is on. Only the report tells: 本地网络 can be looked up on some Macs and not on others. */
function isBlind(id: PermissionId, report: DevicePermissionReport | null): boolean {
  return report !== null && permissionRowStatus(id, report) === 'unknown';
}

export function permissionState(
  id: PermissionId,
  report: DevicePermissionReport,
  asks: PermissionAsks,
): PermissionState {
  // Before the status: a terminal is exempt, whatever is kept under its name.
  if (id === 'local_network' && report.holder.bundleId !== VIBENCH) return 'na';
  const status = permissionRowStatus(id, report);
  if (status === 'granted') return 'on';
  if (asks.waiting?.id === id) return 'wait';
  if (asks.locked === id && (report.screenLocked || (asks.lockedAt != null && asks.lockedAt === report.checkedAt))) {
    return 'locked';
  }
  if (status === 'denied') return 'denied';
  if (asks.unavailable === id) return 'unavailable';
  if (status === 'unknown') return asks.asked.includes(id) ? 'asked' : 'unknown';
  return asks.late.includes(id) ? 'late' : 'off';
}

export interface PermissionWords {
  name: string;
  /** Its page in System Settings. */
  pane: string;
  /** What agents can do with it. */
  on: string;
  /** What goes wrong without it. */
  off: string;
  cost?: string;
  /** Once granted: what they can do now. */
  granted: string;
  /** The system's own question, for one that is asked in a dialog. */
  asks?: string;
  /** 点过了: what was done on the device and what to do there, as macOS does not say whether it is on. */
  blind?: (device: string) => string;
  /** The switches under its name in System Settings, for one kept per app; otherwise the one beside its name. */
  switches?: readonly string[];
  /** Usually absent from the System Settings list; needs '+' and ⇧⌘G or drag from Finder. */
  addByPath?: boolean;
}

/** holder: the name macOS shows in its dialogs. */
export function permissionWords(id: PermissionId, holder: string): PermissionWords {
  switch (id) {
    case 'full_disk_access':
      return {
        name: '完全磁盘访问',
        pane: '完全磁盘访问权限',
        on: 'Agent 能读这台 Mac 上的文件，不用一个文件夹一个文件夹地问你。',
        off: '读桌面、文稿、iCloud 云盘时会弹框。没人点，会话就一直卡着。',
        cost: '所有会话里的 Agent 都能读你的邮件、信息和 Safari 数据。',
        granted: 'Agent 能读这台 Mac 上的文件，包括邮件、信息和 Safari 数据。',
        addByPath: true,
      };
    case 'accessibility':
      return {
        name: '辅助功能',
        pane: '辅助功能',
        on: 'Agent 能点按钮、输入文字，用来操作和测试桌面 App。',
        off: '桌面 App 的自动测试做不了，要你自己点一遍。',
        granted: 'Agent 能操作桌面 App。',
      };
    case 'screen_recording':
      return {
        name: '屏幕录制',
        pane: '屏幕与系统音频录制',
        on: 'Agent 能截屏，把做好的界面拿给你看。',
        off: '截图会失败，带截图的验证做不了。',
        granted: 'Agent 能截屏。macOS 每隔一段时间会再问一次，点「允许」就好。',
      };
    case 'automation':
      return {
        name: '控制其他 App',
        pane: '自动化',
        on: 'Agent 能用脚本让访达等 App 做事。',
        off: '第一次用到时才弹框，没人点，等 2 分钟后失败。',
        granted: 'Agent 能用脚本让访达等 App 做事。',
        asks: `“${holder}”想要控制“访达”`,
        switches: ['访达', 'System Events'],
      };
    case 'local_network':
      return {
        name: '本地网络',
        pane: '本地网络',
        on: 'Agent 能连你局域网里的机器。',
        off: '连不上局域网里的机器和 NAS。',
        granted: 'Agent 能连你局域网里的机器。',
        asks: `“${holder}”想要查找本地网络上的设备`,
        blind: (device) =>
          `已从「${device}」连了一次局域网。弹了框就点「允许」；没弹框说明之前选过，去${settingsPath('本地网络')}看 ${holder} 的开关。`,
      };
    case 'developer_tools':
      return {
        name: '开发者工具',
        pane: '开发者工具',
        on: '新编译的程序第一次运行，不用等系统检查。',
        off: '只是慢一点，什么都不会坏。',
        granted: '新编译的程序第一次运行不用等系统检查。',
        blind: (device) =>
          `已在「${device}」上打开系统设置的「开发者工具」，并在访达里选中了 ${holder}。列表里没有 ${holder} 的话，点列表下面的「+」，按 ⇧⌘G 粘贴下面的路径，选中 ${holder} 后打开开关。系统不让查这一项，打开后直接往下做就行。`,
        addByPath: true,
      };
  }
}

export const settingsPath = (pane: string) => `系统设置 → 隐私与安全性 → ${pane}`;

/** Tail notice shown below the permission panel on both 设置向导 and the device page (PRD). */
export const PERMISSIONS_TAIL_NOTICE =
  '当会话里的 Agent 首次请求访问通讯录、日历或照片时，macOS 会单独询问。请核对正在运行的任务，确认需要这项权限后再允许。授权对其他 Vibench 会话也生效。';

/** The three worth having on; the guide's one black button is on the first that is still off. */
export const SUGGESTED: readonly PermissionId[] = ['full_disk_access', 'accessibility', 'screen_recording'];

export const GROUPS: readonly { name: string; about: string; ids: readonly PermissionId[] }[] = [
  { name: '建议打开', about: '三项都能先不开', ids: SUGGESTED },
  { name: '趁现在点掉', about: '现在点，好过以后弹在没人看的时候', ids: ['automation', 'local_network'] },
  { name: '可选', about: '', ids: ['developer_tools'] },
];

export interface PermissionSummary {
  states: Record<PermissionId, PermissionState>;
  /** 建议打开's own count, in words. */
  suggested: string;
  /** Where the black button is; null while one is waited for, or when all three are on. */
  next: PermissionId | null;
  all: boolean;
  any: boolean;
  /** The ones macOS does not let anyone look up on this Mac. */
  blind: readonly PermissionId[];
  /** The one waited for was refused before: macOS shows no dialog again, only its switch is there. */
  noDialog: boolean;
}

export function permissionSummary(report: DevicePermissionReport, asks: PermissionAsks): PermissionSummary {
  const states = Object.fromEntries(
    PERMISSION_IDS.map((id) => [id, permissionState(id, report, asks)]),
  ) as PermissionSummary['states'];
  const got = SUGGESTED.filter((id) => states[id] === 'on').length;
  const all = got === SUGGESTED.length;
  const waiting = Object.values(states).includes('wait');
  return {
    states,
    suggested: all ? '都打开了' : got ? `已允许 ${got} 项，共 3 项` : '三项都能先不开',
    next: waiting ? null : (SUGGESTED.find((id) => states[id] === 'off') ?? null),
    all,
    any: Object.values(states).includes('on'),
    blind: PERMISSION_IDS.filter((id) => isBlind(id, report)),
    noDialog: asks.waiting?.refused === true,
  };
}

/** Whether a failed permission.request may already have triggered a dialog on the Mac (R5). */
export function isUncertainRequestError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === 'OutcomeUnknownError') return true;
  const code = (error as { code?: unknown }).code;
  return code === 'command_timeout' || code === 'dispatcher_disconnected' || code === 'outcome_unknown';
}

function toRequestError(id: PermissionId, error: unknown): PermissionRequestError {
  const code =
    error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : 'request_failed';
  const message = error instanceof Error ? error.message : String(error);
  return { id, code, message, uncertain: isUncertainRequestError(error) };
}

export interface PermissionMountHandlers {
  online: boolean;
  check: () => Promise<DevicePermissionReport | null>;
  request: (id: PermissionId, mode?: DevicePermissionRequestMode) => Promise<{ outcome: DevicePermissionOutcome }>;
}

export interface PermissionOpenDeps {
  report: DevicePermissionReport | null;
  check: () => Promise<DevicePermissionReport | null>;
  request: (id: PermissionId, mode?: DevicePermissionRequestMode) => Promise<{ outcome: DevicePermissionOutcome }>;
}

interface DeviceSlot {
  asks: PermissionAsks;
  report: DevicePermissionReport | null;
  mounts: Set<PermissionMountHandlers>;
  timer: ReturnType<typeof setTimeout> | null;
  polling: boolean;
  /** Generation counter so clear() or superseded polls drop late results. */
  epoch: number;
}

function addUnique<T>(list: readonly T[], value: T): readonly T[] {
  return list.includes(value) ? list : [...list, value];
}

function removeItem<T>(list: readonly T[], value: T): readonly T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : list;
}

/**
 * External store holding per-device PermissionAsks and the 2s/2min polling loop.
 * Lives outside React so remounts (breakpoint switch, step switch) keep waiting state (R9).
 * Call clear() between stories and on host disconnect (R3).
 */
export function createPermissionAsksStore(clock: { now?: () => number } = {}) {
  const now = () => (clock.now ? clock.now() : Date.now());
  const slots = new Map<string, DeviceSlot>();
  const listeners = new Set<() => void>();

  const emit = () => {
    for (const listener of listeners) listener();
  };

  const slotOf = (deviceId: string): DeviceSlot => {
    let slot = slots.get(deviceId);
    if (!slot) {
      slot = { asks: NO_ASKS, report: null, mounts: new Set(), timer: null, polling: false, epoch: 0 };
      slots.set(deviceId, slot);
    }
    return slot;
  };

  const setAsks = (deviceId: string, next: PermissionAsks) => {
    const slot = slotOf(deviceId);
    if (slot.asks === next) return;
    slot.asks = next;
    emit();
  };

  const stopTimer = (slot: DeviceSlot) => {
    if (slot.timer !== null) {
      clearTimeout(slot.timer);
      slot.timer = null;
    }
  };

  const activeMount = (slot: DeviceSlot): PermissionMountHandlers | undefined => {
    for (const mount of slot.mounts) if (mount.online) return mount;
    return undefined;
  };

  const finishTimeout = (deviceId: string) => {
    const slot = slotOf(deviceId);
    const waiting = slot.asks.waiting;
    if (!waiting) return;
    stopTimer(slot);
    const blind = isBlind(waiting.id, slot.report);
    setAsks(deviceId, {
      ...slot.asks,
      waiting: null,
      late: blind ? slot.asks.late : addUnique(slot.asks.late, waiting.id),
      asked: blind ? addUnique(slot.asks.asked, waiting.id) : slot.asks.asked,
    });
  };

  const applyReport = (
    deviceId: string,
    report: DevicePermissionReport | null,
    request?: PermissionMountHandlers['request'],
  ) => {
    const slot = slotOf(deviceId);
    slot.report = report;
    if (!report) return;
    let next = slot.asks;
    let screenJustGranted = false;

    if (next.locked !== null && !report.screenLocked && next.lockedAt !== report.checkedAt) {
      next = { ...next, locked: null, lockedAt: null };
    }
    const waiting = next.waiting;
    if (waiting) {
      const status = permissionRowStatus(waiting.id, report);
      if (status === 'granted') {
        stopTimer(slot);
        screenJustGranted = waiting.id === 'screen_recording';
        next = {
          ...next,
          waiting: null,
          late: removeItem(next.late, waiting.id),
          screenFollowUp: screenJustGranted ? true : next.screenFollowUp,
        };
      } else if (status === 'denied' && !waiting.refused) {
        // Refused in the dialog just now. One refused earlier is waited for: its switch is being turned on.
        stopTimer(slot);
        next = { ...next, waiting: null };
      } else if (now() - waiting.since >= PERMISSION_WAIT_MS) {
        stopTimer(slot);
        const blind = isBlind(waiting.id, report);
        next = {
          ...next,
          waiting: null,
          late: blind ? next.late : addUnique(next.late, waiting.id),
          asked: blind ? addUnique(next.asked, waiting.id) : next.asked,
        };
      }
    }
    if (next !== slot.asks) setAsks(deviceId, next);

    // Screen recording just turned granted while waiting: trigger the 8x8 capture follow-up prompt once.
    if (screenJustGranted) {
      const req = request ?? activeMount(slot)?.request;
      if (req) {
        void req('screen_recording', undefined).then(
          ({ outcome }) => {
            if (outcome === 'screen_locked') {
              const latest = slotOf(deviceId);
              setAsks(deviceId, { ...latest.asks, screenFollowUp: false });
            }
          },
          () => undefined,
        );
      }
    }
  };

  const schedulePoll = (deviceId: string) => {
    const slot = slotOf(deviceId);
    stopTimer(slot);
    const waiting = slot.asks.waiting;
    const mount = activeMount(slot);
    if (!waiting || !mount || slot.polling) return;
    const remaining = PERMISSION_WAIT_MS - (now() - waiting.since);
    if (remaining <= 0) {
      finishTimeout(deviceId);
      return;
    }
    const delay = Math.min(PERMISSION_POLL_MS, remaining);
    const epoch = slot.epoch;
    slot.timer = setTimeout(() => {
      slot.timer = null;
      if (slot.epoch !== epoch || !slot.asks.waiting) return;
      const currentMount = activeMount(slot);
      if (!currentMount) return;
      if (now() - slot.asks.waiting.since >= PERMISSION_WAIT_MS) {
        finishTimeout(deviceId);
        return;
      }
      slot.polling = true;
      void currentMount
        .check()
        .then(
          (fresh) => {
            if (slot.epoch !== epoch) return;
            applyReport(deviceId, fresh, currentMount.request);
          },
          () => undefined,
        )
        .finally(() => {
          if (slot.epoch !== epoch) return;
          slot.polling = false;
          if (slot.asks.waiting) {
            if (now() - slot.asks.waiting.since >= PERMISSION_WAIT_MS) finishTimeout(deviceId);
            else schedulePoll(deviceId);
          }
        });
    }, delay);
  };

  return {
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    get(deviceId: string | undefined): PermissionAsks {
      if (!deviceId) return NO_ASKS;
      return slots.get(deviceId)?.asks ?? NO_ASKS;
    },

    syncReport(deviceId: string, report: DevicePermissionReport | null): void {
      applyReport(deviceId, report);
      schedulePoll(deviceId);
    },

    mount(deviceId: string, handlers: PermissionMountHandlers): () => void {
      const slot = slotOf(deviceId);
      slot.mounts.add(handlers);
      if (slot.asks.waiting) {
        if (now() - slot.asks.waiting.since >= PERMISSION_WAIT_MS) finishTimeout(deviceId);
        else schedulePoll(deviceId);
      }
      return () => {
        slot.mounts.delete(handlers);
        if (!activeMount(slot)) stopTimer(slot);
      };
    },

    async open(
      deviceId: string,
      id: PermissionId,
      mode: DevicePermissionRequestMode | undefined,
      deps: PermissionOpenDeps,
    ): Promise<void> {
      const slot = slotOf(deviceId);
      if (deps.report) slot.report = deps.report;
      const epoch = slot.epoch;
      setAsks(deviceId, { ...slot.asks, requesting: id, error: null });
      let outcome: DevicePermissionOutcome;
      try {
        ({ outcome } = await deps.request(id, mode));
      } catch (error) {
        if (slot.epoch !== epoch) return;
        const parsed = toRequestError(id, error);
        setAsks(deviceId, {
          ...slot.asks,
          requesting: null,
          waiting: !parsed.uncertain && slot.asks.waiting?.id === id ? null : slot.asks.waiting,
          error: parsed,
        });
        return;
      }
      if (slot.epoch !== epoch) return;
      const current = slot.asks;
      const base: PermissionAsks = {
        ...current,
        requesting: null,
        error: null,
        late: removeItem(current.late, id),
        locked: current.locked === id ? null : current.locked,
        lockedAt: current.locked === id ? null : current.lockedAt,
        unavailable: current.unavailable === id ? null : current.unavailable,
      };
      switch (outcome) {
        case 'prompted':
        case 'settings_opened': {
          if (isBlind(id, slot.report)) {
            // Looking again would never tell: it is 点过了 at once. Another one waited for goes on.
            if (base.waiting?.id === id) stopTimer(slot);
            setAsks(deviceId, {
              ...base,
              waiting: base.waiting?.id === id ? null : base.waiting,
              asked: addUnique(base.asked, id),
            });
            return;
          }
          const refused = slot.report !== null && permissionRowStatus(id, slot.report) === 'denied';
          setAsks(deviceId, { ...base, waiting: { id, since: now(), ...(refused && { refused }) } });
          schedulePoll(deviceId);
          return;
        }
        case 'already_granted': {
          stopTimer(slot);
          setAsks(deviceId, {
            ...base,
            waiting: base.waiting?.id === id ? null : base.waiting,
          });
          try {
            const fresh = await deps.check();
            if (slot.epoch === epoch) applyReport(deviceId, fresh, deps.request);
          } catch {
            // Keep the already_granted transition even if the follow-up refresh failed.
          }
          return;
        }
        case 'screen_locked': {
          if (base.waiting?.id === id) stopTimer(slot);
          setAsks(deviceId, {
            ...base,
            waiting: base.waiting?.id === id ? null : base.waiting,
            locked: id,
            lockedAt: slot.report?.checkedAt ?? null,
          });
          return;
        }
        case 'unavailable': {
          if (base.waiting?.id === id) stopTimer(slot);
          setAsks(deviceId, {
            ...base,
            waiting: base.waiting?.id === id ? null : base.waiting,
            unavailable: id,
          });
          return;
        }
      }
    },

    /** Clears every device's waiting state and active timers (stories and host disconnect). */
    clear(): void {
      for (const slot of slots.values()) {
        slot.epoch += 1;
        stopTimer(slot);
        slot.mounts.clear();
      }
      slots.clear();
      emit();
    },
  };
}
