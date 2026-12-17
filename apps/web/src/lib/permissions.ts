// One macOS permission as the row in 设置向导 and on the device page shows it
// (kb/plans/2026-12-17-onboarding/setup-guide.md「一项授权的状态」). The device reports only what macOS says
// (permissions.md); waiting, late and 点过了 belong to the page that is open, 不适用 to who holds the permission.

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

export type PermissionStatus = 'granted' | 'denied' | 'not_determined' | 'unknown';

/** What the device said last. */
export interface PermissionReport {
  /** Whose name macOS keeps the permissions under: Vibench, or the terminal it was started from. */
  holder: { name: string; bundleId: string | null };
  screenLocked: boolean;
  statuses: Record<PermissionId, PermissionStatus>;
}

/** What the user did on this page; gone with it. */
export interface PermissionAsks {
  /** The one opened and not yet seen granted, with when; opening another takes its place. */
  waiting: { id: PermissionId; since: number } | null;
  /** Opened, and nothing seen before the deadline. */
  late: readonly PermissionId[];
  /** Opened, for one macOS does not let anyone look up. */
  asked: readonly PermissionId[];
  /** Refused by a locked screen when opened. */
  locked: PermissionId | null;
}

export const NO_ASKS: PermissionAsks = { waiting: null, late: [], asked: [], locked: null };

export type PermissionState = 'off' | 'wait' | 'on' | 'late' | 'locked' | 'denied' | 'na' | 'unknown' | 'asked';

const VIBENCH = 'dev.vibench.host';

export function permissionState(id: PermissionId, report: PermissionReport, asks: PermissionAsks): PermissionState {
  const status = report.statuses[id];
  if (status === 'granted') return 'on';
  if (id === 'local_network' && report.holder.bundleId !== VIBENCH) return 'na';
  if (asks.waiting?.id === id) return 'wait';
  if (asks.locked === id && report.screenLocked) return 'locked';
  if (status === 'unknown') return asks.asked.includes(id) ? 'asked' : 'unknown';
  if (status === 'denied') return 'denied';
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
  /** 点过了: what to go by, as macOS does not say. */
  blind?: string;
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
      };
    case 'local_network':
      return {
        name: '本地网络',
        pane: '本地网络',
        on: 'Agent 能连你局域网里的机器。',
        off: '连不上局域网里的机器和 NAS。',
        granted: 'Agent 能连你局域网里的机器。',
        asks: `“${holder}”想要查找本地网络上的设备`,
        blind: '连不上局域网的机器时，再来点一次。',
      };
    case 'developer_tools':
      return {
        name: '开发者工具',
        pane: '开发者工具',
        on: '新编译的程序第一次运行，不用等系统检查。',
        off: '只是慢一点，什么都不会坏。',
        granted: '新编译的程序第一次运行不用等系统检查。',
        blind: `想确认的话，去系统设置里看 ${holder} 的开关。`,
      };
  }
}

export const settingsPath = (pane: string) => `系统设置 → 隐私与安全性 → ${pane}`;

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
}

export function permissionSummary(report: PermissionReport, asks: PermissionAsks): PermissionSummary {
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
  };
}
