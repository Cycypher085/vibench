import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type {
  DevicePermissionId,
  DevicePermissionOutcome,
  DevicePermissionReport,
  DevicePermissionRequestMode,
  DevicePermissionStatus,
} from '@vibench/http';
import { permissionId } from '../../../packages/protocol/src/commands.ts';
import { SUGGESTED_PERMISSIONS } from '../../../apps/server/src/domain/setup-guide/steps.ts';
import {
  createPermissionAsksStore,
  NO_ASKS,
  PERMISSION_IDS,
  PERMISSION_POLL_MS,
  PERMISSION_WAIT_MS,
  PROTOCOL_TO_ROW,
  type PermissionAsks,
  type PermissionId,
  permissionRowStatus,
  permissionState,
  permissionSummary,
  permissionWords,
  SUGGESTED,
} from '../src/lib/permissions.ts';

const VIBENCH = { name: 'Vibench', path: '/Applications/Vibench.app', bundleId: 'dev.vibench.host' };
const TERMINAL = { name: 'iTerm2', path: '/Applications/iTerm.app', bundleId: 'com.googlecode.iterm2' };

function report(
  overrides: Partial<Record<DevicePermissionId, DevicePermissionStatus>> = {},
  rest: Partial<Omit<DevicePermissionReport, 'items'>> = {},
): DevicePermissionReport {
  return {
    holder: VIBENCH,
    screenLocked: false,
    checkedAt: '2026-12-18T00:00:00.000Z',
    stale: false,
    items: permissionId.options.map((id) => ({ id, status: overrides[id] ?? 'not_determined' })),
    ...rest,
  };
}
const asks = (change: Partial<PermissionAsks>): PermissionAsks => ({ ...NO_ASKS, ...change });

describe('协议与 Server 对照', () => {
  it('协议里的每一项授权名都映射到 Web 文案表，少一项就失败', () => {
    expect(Object.keys(PROTOCOL_TO_ROW).sort()).toEqual([...permissionId.options].sort());
    for (const id of permissionId.options) {
      const rowId = PROTOCOL_TO_ROW[id];
      expect(PERMISSION_IDS).toContain(rowId);
      const words = permissionWords(rowId, 'Vibench');
      expect(words.name.length).toBeGreaterThan(0);
      expect(words.pane.length).toBeGreaterThan(0);
      expect(words.on.length).toBeGreaterThan(0);
      expect(words.off.length).toBeGreaterThan(0);
      expect(words.granted.length).toBeGreaterThan(0);
    }
  });

  it('建议项列表在 Server 向导和 Web 面板之间逐项一致 (R7)', () => {
    expect([...SUGGESTED]).toEqual([...SUGGESTED_PERMISSIONS]);
  });

  it('向导和设备授权面板不出现麦克风、摄像头', () => {
    const files = [
      '../src/lib/permissions.ts',
      '../src/features/devices/PermissionRows.tsx',
      '../src/features/devices/PermissionsSection.tsx',
      '../src/features/setup-guide/PermissionsStep.tsx',
    ];
    for (const rel of files) {
      const text = readFileSync(new URL(rel, import.meta.url), 'utf8');
      expect(text, rel).not.toMatch(/麦克风|摄像头/);
    }
  });
});

describe('permissionRowStatus · 自动化合并', () => {
  it.each([
    ['两个都允许', 'granted', 'granted', 'granted'],
    ['一个允许一个拒绝', 'granted', 'denied', 'denied'],
    ['一个没问过一个拒绝', 'not_determined', 'denied', 'denied'],
    ['一个允许一个没问过', 'granted', 'not_determined', 'not_determined'],
    ['目标没运行（unknown）和没问过', 'unknown', 'not_determined', 'not_determined'],
    ['两个目标都没运行（unknown）', 'unknown', 'unknown', 'not_determined'],
  ] as const)('%s', (_name, finder, sysEvents, expected) => {
    const given = report({ automation_finder: finder, automation_system_events: sysEvents });
    expect(permissionRowStatus('automation', given)).toBe(expected);
  });
});

describe('permissionState', () => {
  const id: PermissionId = 'full_disk_access';
  const waiting = { id, since: 0 } as const;
  it.each([
    ['没打开', report(), NO_ASKS, 'off'],
    ['点过、还没查到', report(), asks({ waiting }), 'wait'],
    ['等了两分钟', report(), asks({ late: [id] }), 'late'],
    ['等过又点了一次', report(), asks({ waiting, late: [id] }), 'wait'],
    ['锁着屏时点的', report({}, { screenLocked: true }), asks({ locked: id }), 'locked'],
    ['锁屏在检查后发生（同一份 checkedAt）', report({}, { screenLocked: false }), asks({ locked: id, lockedAt: '2026-12-18T00:00:00.000Z' }), 'locked'],
    ['解锁以后（重新检查后 checkedAt 变新）', report({}, { screenLocked: false, checkedAt: '2026-12-18T00:00:05.000Z' }), asks({ locked: id, lockedAt: '2026-12-18T00:00:00.000Z' }), 'off'],
    ['解锁以后', report(), asks({ locked: id }), 'off'],
    ['拒绝过', report({ [id]: 'denied' }), NO_ASKS, 'denied'],
    ['拒绝过、去设置里了', report({ [id]: 'denied' }), asks({ waiting }), 'wait'],
    ['允许了，不管之前怎样', report({ [id]: 'granted' }), asks({ waiting, late: [id], locked: id }), 'on'],
  ] as const)('%s', (_name, given, done, state) => {
    expect(permissionState(id, given, done)).toBe(state);
  });

  it('查不到的：没点过是 unknown，点过是 asked，没连局域网是 unavailable', () => {
    const unknown = report({ local_network: 'unknown' });
    expect(permissionState('local_network', unknown, NO_ASKS)).toBe('unknown');
    expect(permissionState('local_network', unknown, asks({ asked: ['local_network'] }))).toBe('asked');
    expect(permissionState('local_network', unknown, asks({ unavailable: 'local_network' }))).toBe('unavailable');
  });

  it('从终端启动：只有本地网络不适用，别的照常', () => {
    const terminal = report({ local_network: 'unknown' }, { holder: TERMINAL });
    expect(permissionState('local_network', terminal, NO_ASKS)).toBe('na');
    expect(permissionState('accessibility', terminal, NO_ASKS)).toBe('off');
  });
});

describe('permissionSummary', () => {
  it('黑按钮指着第一项没打开的建议项；有一项在等时没有；都打开了也没有', () => {
    expect(permissionSummary(report(), NO_ASKS)).toMatchObject({ next: 'full_disk_access', any: false, all: false });
    const one = report({ full_disk_access: 'granted' });
    expect(permissionSummary(one, NO_ASKS)).toMatchObject({
      next: 'accessibility',
      any: true,
      suggested: '已允许 1 项，共 3 项',
    });
    expect(permissionSummary(one, asks({ waiting: { id: 'automation', since: 0 } })).next).toBeNull();
    const three = report({ full_disk_access: 'granted', accessibility: 'granted', screen_recording: 'granted' });
    expect(permissionSummary(three, NO_ASKS)).toMatchObject({ next: null, all: true, suggested: '都打开了' });
  });
});

describe('createPermissionAsksStore · 2 秒复查 / 2 分钟超时 / 重挂不丢 / 屏幕录制自动截屏', () => {
  it('等待中每 2 秒复查一次，允许后立刻停止；屏幕录制刚允许时自动发一次截屏请求', async () => {
    vi.useFakeTimers();
    try {
      const store = createPermissionAsksStore();
      let current = report();
      const requests: Array<{ id: PermissionId; mode?: DevicePermissionRequestMode }> = [];
      const check = vi.fn(async () => current);
      const request = vi.fn(async (id: PermissionId, mode?: DevicePermissionRequestMode): Promise<{ outcome: DevicePermissionOutcome }> => {
        requests.push({ id, mode });
        return { outcome: 'prompted' };
      });
      const detach = store.mount('dev1', { online: true, check, request });
      store.syncReport('dev1', current);

      await store.open('dev1', 'screen_recording', undefined, { report: current, request, check });
      expect(store.get('dev1').waiting?.id).toBe('screen_recording');

      // 2 秒后复查 1 次，还未允许
      await vi.advanceTimersByTimeAsync(PERMISSION_POLL_MS);
      expect(check).toHaveBeenCalledTimes(1);
      expect(store.get('dev1').waiting?.id).toBe('screen_recording');

      // 2 秒后复查第 2 次，此时已允许 -> 退出等待并自动发一次 screen_recording 请求
      current = report({ screen_recording: 'granted' }, { checkedAt: '2026-12-18T00:00:04.000Z' });
      await vi.advanceTimersByTimeAsync(PERMISSION_POLL_MS);
      expect(check).toHaveBeenCalledTimes(2);
      expect(store.get('dev1').waiting).toBeNull();
      expect(store.get('dev1').screenFollowUp).toBe(true);
      expect(requests).toEqual([
        { id: 'screen_recording', mode: undefined },
        { id: 'screen_recording', mode: undefined },
      ]);

      // 不再继续轮询
      await vi.advanceTimersByTimeAsync(PERMISSION_POLL_MS * 3);
      expect(check).toHaveBeenCalledTimes(2);
      detach();
    } finally {
      vi.useRealTimers();
    }
  });

  it('2 分钟没等到转 late；重挂组件后不丢等待状态和剩余计时 (R9)', async () => {
    vi.useFakeTimers();
    try {
      const store = createPermissionAsksStore();
      const current = report();
      const check = vi.fn(async () => current);
      const request = vi.fn(async (): Promise<{ outcome: DevicePermissionOutcome }> => ({ outcome: 'settings_opened' }));

      let detach = store.mount('dev1', { online: true, check, request });
      await store.open('dev1', 'full_disk_access', undefined, { report: current, request, check });
      const since = store.get('dev1').waiting!.since;

      await vi.advanceTimersByTimeAsync(60_000);
      expect(store.get('dev1').waiting).toEqual({ id: 'full_disk_access', since });

      // 模拟面板卸载再重新挂载（如跨断点或切步骤回来）
      detach();
      const checksAtUnmount = check.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      // 卸载期间不白轮询
      expect(check).toHaveBeenCalledTimes(checksAtUnmount);
      expect(store.get('dev1').waiting).toEqual({ id: 'full_disk_access', since });

      // 重新挂载后继续等待剩余的 50 秒，到总计 2 分钟转 late
      detach = store.mount('dev1', { online: true, check, request });
      await vi.advanceTimersByTimeAsync(50_000);
      expect(store.get('dev1').waiting).toBeNull();
      expect(store.get('dev1').late).toContain('full_disk_access');

      const afterLate = check.mock.calls.length;
      await vi.advanceTimersByTimeAsync(PERMISSION_POLL_MS * 3);
      expect(check).toHaveBeenCalledTimes(afterLate);
      detach();
    } finally {
      vi.useRealTimers();
    }
  });

  it('unknown 项等满 2 分钟收成 asked，不转 late；unavailable / screen_locked / already_granted / mode=settings 正确处理', async () => {
    vi.useFakeTimers();
    try {
      const store = createPermissionAsksStore();
      const current = report({ local_network: 'unknown', developer_tools: 'unknown' });
      const check = vi.fn(async () => current);
      const request = vi.fn<
        (id: PermissionId, mode?: DevicePermissionRequestMode) => Promise<{ outcome: DevicePermissionOutcome }>
      >();
      const detach = store.mount('dev1', { online: true, check, request });

      request.mockResolvedValueOnce({ outcome: 'unavailable' });
      await store.open('dev1', 'local_network', undefined, { report: current, request, check });
      expect(store.get('dev1').unavailable).toBe('local_network');
      expect(store.get('dev1').waiting).toBeNull();

      request.mockResolvedValueOnce({ outcome: 'screen_locked' });
      await store.open('dev1', 'accessibility', undefined, { report: current, request, check });
      expect(store.get('dev1').locked).toBe('accessibility');
      expect(store.get('dev1').lockedAt).toBe(current.checkedAt);

      request.mockResolvedValueOnce({ outcome: 'already_granted' });
      await store.open('dev1', 'accessibility', 'settings', { report: current, request, check });
      expect(request).toHaveBeenLastCalledWith('accessibility', 'settings');
      expect(check).toHaveBeenCalledTimes(1);

      request.mockResolvedValueOnce({ outcome: 'settings_opened' });
      await store.open('dev1', 'developer_tools', undefined, { report: current, request, check });
      expect(store.get('dev1').waiting?.id).toBe('developer_tools');
      expect(store.get('dev1').asked).toContain('developer_tools');
      await vi.advanceTimersByTimeAsync(PERMISSION_WAIT_MS);
      expect(store.get('dev1').waiting).toBeNull();
      expect(store.get('dev1').late).not.toContain('developer_tools');
      expect(permissionState('developer_tools', current, store.get('dev1'))).toBe('asked');

      // R5: 命令超时时记录不确定错误，不自动重试
      const timeoutError = Object.assign(new Error('命令超时'), { code: 'command_timeout' });
      request.mockRejectedValueOnce(timeoutError);
      await store.open('dev1', 'accessibility', undefined, { report: current, request, check });
      expect(store.get('dev1').error).toMatchObject({ id: 'accessibility', code: 'command_timeout', uncertain: true });

      store.clear();
      expect(store.get('dev1')).toEqual(NO_ASKS);
      detach();
    } finally {
      vi.useRealTimers();
    }
  });
});

it('弹框里写授权记在谁名下', () => {
  expect(permissionWords('automation', 'iTerm2').asks).toBe('“iTerm2”想要控制“访达”');
});
