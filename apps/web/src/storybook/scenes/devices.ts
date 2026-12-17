import type {
  Device,
  DeviceAgent,
  DeviceCheck,
  QuotaWindow,
} from '@/lib/api/types.ts';
import type { DeviceParts } from '../fake-server.ts';
import { ago, DEVICE_ID, device, PROJECT_ID } from '../fixtures.ts';

// The devices page and a device's page (PRD 设备管理页): a master with its projects, a sub-device
// that reaches it, a Mac just added, devices of the same name, every check that can fail, the last
// known quota in each of its states, access between devices, an upgrade, a device gone offline.
// The checks follow the server's list (apps/server/src/domain/device-checks.ts): its titles, its
// order, and its fixes for what did not pass.

/** The Mac mini of fixtures.ts: the master of shop-api. */
export const MASTER_ID = DEVICE_ID;
/** A Mac added with the install command, so its id is the server's ULID. */
export const SUB_ID = 'dsp_01K8ZQ3J5V6W7X8Y9Z0A1B7Q2K';

const FIXES: Record<string, { title: string; fix: string }> = {
  git: { title: 'Git', fix: 'xcode-select --install' },
  git_identity: {
    title: 'Git 提交身份',
    fix: 'git config --global user.name "Your Name"\ngit config --global user.email "you@example.com"',
  },
  rsync: { title: 'rsync', fix: 'brew install rsync' },
  mise: { title: 'mise', fix: 'brew install mise' },
  uv: { title: 'uv', fix: 'curl -LsSf https://astral.sh/uv/install.sh | sh' },
  claude_proxy: { title: 'Claude 代理', fix: '检查 Dispatcher 的 claude_proxy 配置及代理服务，然后重启 Dispatcher' },
  remote_login: { title: '远程登录', fix: '系统设置 → 通用 → 共享 → 远程登录；需要时开启允许远程用户完全磁盘访问' },
  claude_installed: { title: 'Claude Code 已安装', fix: 'curl -fsSL https://claude.ai/install.sh | bash' },
  claude_authenticated: { title: 'Claude Code 已登录', fix: 'claude auth login' },
  agy_installed: { title: 'Antigravity 已安装', fix: '安装 Antigravity CLI 后在终端运行 agy login' },
  agy_authenticated: { title: 'Antigravity 已登录', fix: 'agy login' },
  codex_installed: { title: 'Codex 已安装', fix: 'brew install --cask codex' },
  codex_authenticated: { title: 'Codex 已登录', fix: 'codex login' },
  claude_guard: { title: 'Claude 保护状态', fix: '先排查保护暂停的原因；保护解除后手动恢复任务' },
};

type Status = DeviceCheck['status'];

/** When the protection state last changed: the server adds it to the check's detail, apart from when it was checked. */
const GUARD_CHANGED = ago(7200);

function check(id: string, status: Status = 'pass', fields: Partial<DeviceCheck> = {}): DeviceCheck {
  const known = FIXES[id];
  // The server's detail for the protection: its reason (or whether it is clear), then when it changed.
  const guard =
    id === 'claude_guard' && fields.detail === undefined
      ? { detail: `${status === 'pass' ? '保护已解除' : '保护已暂停'}\n状态变化于 ${GUARD_CHANGED}` }
      : {};
  const title = known?.title ?? (id.endsWith(':ssh') ? '主设备 SSH 连通' : '主设备仓库读取');
  const fix = known?.fix ?? '确认主设备在线、SSH 地址及访问授权，然后重新检查';
  return {
    id,
    title,
    status,
    checkedAt: ago(300),
    stale: false,
    ...(status === 'missing' || status === 'fail' ? { fix } : {}),
    ...guard,
    ...fields,
  };
}

/**
 * The whole checklist in the server's order, everything passed unless `statuses` says otherwise.
 * `masters` adds the two checks against each master; remote login is not applicable unless given.
 */
function checklist(
  statuses: Record<string, Status | Partial<DeviceCheck>> = {},
  masters: Array<{ id: string; repo: string }> = [],
): DeviceCheck[] {
  const one = (id: string, fallback: Status = 'pass') => {
    const given = statuses[id];
    if (given === undefined)
      return check(id, fallback, fallback === 'na' ? { detail: '仅在本机是主设备且存在其他设备时需要' } : {});
    return typeof given === 'string' ? check(id, given) : check(id, given.status ?? fallback, given);
  };
  return [
    ...['git', 'git_identity', 'rsync', 'mise', 'uv', 'claude_proxy'].map((id) => one(id)),
    one('remote_login', 'na'),
    ...masters.flatMap((master) => [one(`master:${master.id}:ssh`), one(`master:${master.id}:repo:${master.repo}`)]),
    ...[
      'claude_installed',
      'claude_authenticated',
      'codex_installed',
      'codex_authenticated',
      'agy_installed',
      'agy_authenticated',
      'claude_guard',
    ].map((id) => one(id)),
  ];
}

export function quotaWindow(fields: Partial<QuotaWindow> = {}): QuotaWindow {
  return {
    window: 'five_hour',
    status: null,
    usedPercent: 23,
    resetsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
    observedAt: ago(1200),
    expired: false,
    exhausted: false,
    ...fields,
  };
}

export function agent(name: DeviceAgent['agent'], fields: Partial<DeviceAgent> = {}): DeviceAgent {
  return {
    agent: name,
    installed: true,
    version: name === 'claude' ? '2.1.283' : '0.163.0',
    authenticated: true,
    account: { label: 'r***@example.com', plan: name === 'claude' ? 'max' : 'pro' },
    checkedAt: ago(300),
    stale: false,
    quota: { offline: false, windows: [] },
    ...fields,
  };
}

export function parts(fields: Partial<DeviceParts> = {}): DeviceParts {
  return {
    access: { subDevices: [], masters: [] },
    agents: [
      agent('claude', {
        quota: {
          offline: false,
          windows: [
            quotaWindow(),
            quotaWindow({
              window: 'seven_day',
              usedPercent: 35,
              resetsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
            }),
          ],
        },
      }),
      agent('agy', {
        version: '1.5.32',
        account: null,
        quota: {
          offline: false,
          windows: [
            quotaWindow({ window: 'gemini-5h', usedPercent: 3 }),
            quotaWindow({
              window: 'gemini-weekly',
              usedPercent: 22,
              resetsAt: new Date(Date.now() + 4 * 86400000).toISOString(),
            }),
          ],
        },
      }),
      agent('codex', { quota: { offline: false, windows: [quotaWindow({ window: 'codex:10080', usedPercent: 29 })] } }),
    ],
    checks: checklist(),
    ...fields,
  };
}

const CLEAR_GUARD = { state: 'clear' as const, reason: '', changedAt: GUARD_CHANGED };

/**
 * The Mac mini: master of shop-api, ready, the SSH address set, two sessions running. It is the first
 * Mac, whose Dispatcher does not upgrade itself.
 */
export function master(fields: Partial<Device> = {}): Device {
  return device({
    id: MASTER_ID,
    name: 'Mac mini',
    masterOf: [PROJECT_ID],
    runningSessions: 2,
    sshTarget: 'me@Mac-mini.local',
    sshTargetSuggestion: 'me@Mac-mini.local',
    autoUpdate: false,
    claudeProxy: 'http://127.0.0.1:7897',
    claudeGuard: CLEAR_GUARD,
    readiness: { state: 'ready', reasons: [] },
    ...fields,
  });
}

/** A MacBook Pro added with the install command (it upgrades itself): a sub-device of the Mac mini's projects. */
export function sub(fields: Partial<Device> = {}): Device {
  return device({
    id: SUB_ID,
    name: 'MacBook Pro',
    version: '0.1.0',
    autoUpdate: true,
    sshTargetSuggestion: 'me@MacBook-Pro.local',
    claudeProxy: 'none',
    claudeGuard: CLEAR_GUARD,
    readiness: { state: 'ready', reasons: [] },
    lastConnectedAt: ago(900),
    ...fields,
  });
}
