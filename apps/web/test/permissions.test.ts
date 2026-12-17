import { describe, expect, it } from 'vitest';
import {
  NO_ASKS,
  PERMISSION_IDS,
  type PermissionAsks,
  type PermissionId,
  type PermissionReport,
  permissionState,
  type PermissionStatus,
  permissionSummary,
  permissionWords,
} from '../src/lib/permissions.ts';

const VIBENCH = { name: 'Vibench', bundleId: 'dev.vibench.host' };
const TERMINAL = { name: 'iTerm2', bundleId: 'com.googlecode.iterm2' };

function report(
  statuses: Partial<Record<PermissionId, PermissionStatus>> = {},
  rest: Partial<PermissionReport> = {},
): PermissionReport {
  const all = Object.fromEntries(PERMISSION_IDS.map((id) => [id, 'not_determined'])) as PermissionReport['statuses'];
  return { holder: VIBENCH, screenLocked: false, statuses: { ...all, ...statuses }, ...rest };
}
const asks = (change: Partial<PermissionAsks>): PermissionAsks => ({ ...NO_ASKS, ...change });

describe('permissionState', () => {
  const id = 'full_disk_access';
  const waiting = { id, since: 0 } as const;
  it.each([
    ['没打开', report(), NO_ASKS, 'off'],
    ['点过、还没查到', report(), asks({ waiting }), 'wait'],
    ['等了两分钟', report(), asks({ late: [id] }), 'late'],
    ['等过又点了一次', report(), asks({ waiting, late: [id] }), 'wait'],
    ['锁着屏时点的', report({}, { screenLocked: true }), asks({ locked: id }), 'locked'],
    ['解锁以后', report(), asks({ locked: id }), 'off'],
    ['拒绝过', report({ [id]: 'denied' }), NO_ASKS, 'denied'],
    ['拒绝过、去设置里了', report({ [id]: 'denied' }), asks({ waiting }), 'wait'],
    ['允许了，不管之前怎样', report({ [id]: 'granted' }), asks({ waiting, late: [id], locked: id }), 'on'],
  ] as const)('%s', (_name, given, done, state) => {
    expect(permissionState(id, given, done)).toBe(state);
  });

  it('查不到的：没点过是 unknown，点过是 asked', () => {
    const unknown = report({ local_network: 'unknown' });
    expect(permissionState('local_network', unknown, NO_ASKS)).toBe('unknown');
    expect(permissionState('local_network', unknown, asks({ asked: ['local_network'] }))).toBe('asked');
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

it('弹框里写授权记在谁名下', () => {
  expect(permissionWords('automation', 'iTerm2').asks).toBe('“iTerm2”想要控制“访达”');
});
