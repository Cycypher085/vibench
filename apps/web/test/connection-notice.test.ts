import { describe, expect, it } from 'vitest';
import {
  type ConnectionView,
  connectionView,
  dropHistory,
  latency,
  menuLine,
  pushLabel,
  statusSince,
  LONG_OFFLINE_MS,
  loginWait,
  logoutOutcome,
  refusalReason,
  statusLabel,
  switchingLine,
  unknownNotice,
} from '../src/lib/tunnel/connection-notice.ts';

const noticeOf = (view: ConnectionView) => (view.place === 'page' ? view.notice : undefined);
import type { ConnectionState } from '../src/lib/tunnel/connection.ts';

// What the hosted page shows for each state of its connection (PRD 功能 4; tunnel-spec「Web 连接、
// 凭据和错误语义」): each one on its own, never all of them as 网络错误.

const NOW = 1_000_000;
const state = (changes: Partial<ConnectionState>): ConnectionState => ({
  status: 'connected',
  path: 'relay',
  hostName: 'Atlas',
  since: NOW,
  retryAt: undefined,
  host: undefined,
  unknown: 0,
  stopped: false,
  connectedOnce: true,
  reconnects: 0,
  ...changes,
});

describe('整页还是顶部提示', () => {
  it('没配对：连接你的 Mac', () => {
    expect(connectionView(state({ status: 'unpaired', connectedOnce: false }), NOW).place).toBe('unpaired');
  });

  it('连接中：3 秒之内只有加载，之后说「正在连接 Atlas…」', () => {
    expect(connectionView(state({ status: 'connecting', connectedOnce: false, since: NOW - 2999 }), NOW)).toEqual({
      place: 'loading',
    });
    expect(connectionView(state({ status: 'connecting', connectedOnce: false, since: NOW - 3000 }), NOW)).toMatchObject(
      {
        place: 'page',
        notice: { title: '正在连接 Atlas…' },
      },
    );
  });

  it('还没连上过就不在线、连不上中转、中转繁忙：整页说明，写着多久后自动重试，可以现在重试', () => {
    expect(
      connectionView(state({ status: 'host_offline', connectedOnce: false, retryAt: NOW + 4200 }), NOW),
    ).toMatchObject({
      place: 'page',
      notice: {
        tone: 'caution',
        title: 'Atlas 现在不在线',
        retry: '5 秒后自动重试',
        action: { kind: 'retry', label: '现在重试' },
      },
    });
    expect(
      connectionView(state({ status: 'relay_unreachable', connectedOnce: false, retryAt: NOW + 1000 }), NOW),
    ).toMatchObject({
      place: 'page',
      notice: { title: '连不上中转服务', retry: '1 秒后自动重试' },
    });
    expect(connectionView(state({ status: 'busy', connectedOnce: false, retryAt: NOW + 30_000 }), NOW)).toMatchObject({
      place: 'page',
      notice: { title: '中转服务暂时繁忙' },
    });
  });

  it('用着用着断了：页面留着，顶部提示；主机不在线、连不上中转各说各的', () => {
    expect(connectionView(state({ status: 'reconnecting' }), NOW)).toMatchObject({
      place: 'app',
      banner: { title: '正在重新连接…', body: '' },
    });
    expect(connectionView(state({ status: 'host_offline', retryAt: NOW + 2000 }), NOW)).toMatchObject({
      place: 'app',
      banner: { title: 'Atlas 现在不在线', retry: '2 秒后自动重试' },
    });
    expect(connectionView(state({ status: 'relay_unreachable', retryAt: NOW + 2000 }), NOW)).toMatchObject({
      place: 'app',
      banner: { title: '连不上中转服务' },
    });
  });

  it('身份验证失败：任何时候都是整页，不自动重试；先给「用原来的公钥再试一次」，断开并重新配对是第二条路（要确认，C-O4）', () => {
    const view = connectionView(state({ status: 'identity_failed' }), NOW);
    expect(view).toMatchObject({
      place: 'page',
      notice: {
        tone: 'danger',
        title: '无法验证 Atlas 的身份',
        action: { kind: 'recheck', label: '用原来的公钥再试一次' },
        disconnect: '断开并重新配对',
      },
    });
    expect(noticeOf(view)!.retry).toBeUndefined();
    // A relay that broke one handshake is one of the causes it names; trusting another key is not offered.
    expect(noticeOf(view)!.body).toMatch(/中转/);
    expect(noticeOf(view)!.body).toMatch(/不会自动信任新的身份/);
  });

  it('本地存储读不出：整页', () => {
    expect(connectionView(state({ status: 'storage_failed', connectedOnce: false }), NOW)).toMatchObject({
      place: 'page',
      notice: { tone: 'danger', title: '读不到这台设备上的配对资料', action: { kind: 'reload' } },
    });
  });

  it('断开时这台设备上的配对资料没能清掉：任何时候都是整页，不说已断开，刷新再试一次', () => {
    for (const connectedOnce of [false, true]) {
      const view = connectionView(state({ status: 'disconnect_failed', connectedOnce }), NOW);
      expect(view).toMatchObject({
        place: 'page',
        notice: { tone: 'danger', title: '断开没有完成', action: { kind: 'reload', label: '刷新页面再试一次' } },
      });
      expect(noticeOf(view)!.body).toContain('不会再用它连接');
    }
  });

  it('中转不认这个网页的连接方式：不自动重试，提示刷新', () => {
    expect(
      connectionView(state({ status: 'relay_unreachable', stopped: true, connectedOnce: false }), NOW),
    ).toMatchObject({
      place: 'page',
      notice: { title: '连不上中转服务', action: { kind: 'reload' } },
    });
  });

  it('连上过之后中转才不认这个网页：页面留着，红色提示要刷新', () => {
    expect(connectionView(state({ status: 'relay_unreachable', stopped: true }), NOW)).toMatchObject({
      place: 'app',
      banner: { tone: 'danger', title: '连不上中转服务', action: { kind: 'reload' } },
    });
  });

  it('版本不一致：还没连上过是整页（版本提示在上面），连上过就留在页面上由顶部的版本提示说', () => {
    expect(connectionView(state({ status: 'version_blocked', connectedOnce: false }), NOW)).toMatchObject({
      place: 'version',
    });
    expect(connectionView(state({ status: 'version_blocked' }), NOW)).toEqual({ place: 'app' });
  });

  it('已连接、需要登录：页面自己显示（登录页）', () => {
    expect(connectionView(state({}), NOW)).toEqual({ place: 'app' });
    expect(connectionView(state({ status: 'auth_required' }), NOW)).toEqual({ place: 'app' });
  });

  it('不知道主机名时说「你的 Mac」', () => {
    expect(noticeOf(connectionView(state({ status: 'identity_failed', hostName: null }), NOW))!.title).toBe(
      '无法验证你的 Mac 的身份',
    );
  });
});

describe('长时间不在线（主机可能重新加入过中转或被移出）', () => {
  // The relay says host_offline for a host ID it does not know as for one not online (A4-I 低 2):
  // a pairing whose host joined again under a new ID waits forever unless the page says so.
  const bannerOf = (view: ConnectionView) => (view.place === 'app' ? view.banner : undefined);

  it('不在线还不到两分钟：照旧说会自动重试、不用操作，不给断开', () => {
    const offline = state({ status: 'host_offline', since: NOW - LONG_OFFLINE_MS + 1, retryAt: NOW + 8000 });
    expect(LONG_OFFLINE_MS).toBe(120_000);
    for (const view of [connectionView({ ...offline, connectedOnce: false }, NOW), connectionView(offline, NOW)]) {
      const notice = noticeOf(view) ?? bannerOf(view);
      expect(notice).toMatchObject({ body: expect.stringContaining('不用操作'), action: { kind: 'retry' } });
      expect(notice?.disconnect).toBeUndefined();
    }
  });

  it('连续不在线满两分钟：不再说不用操作；说可能重新加入过中转或被移出了中转，要断开后用新链接配对；整页和顶部提示都给断开这台主机', () => {
    const offline = state({ status: 'host_offline', since: NOW - LONG_OFFLINE_MS, retryAt: NOW + 16000 });
    for (const view of [connectionView({ ...offline, connectedOnce: false }, NOW), connectionView(offline, NOW)]) {
      const notice = noticeOf(view) ?? bannerOf(view);
      expect(notice).toMatchObject({
        title: 'Atlas 现在不在线',
        retry: '16 秒后自动重试',
        action: { kind: 'retry', label: '现在重试' },
        disconnect: '断开这台主机',
      });
      expect(notice!.body).not.toContain('不用操作');
      expect(notice!.body).toContain('重新加入过中转');
      expect(notice!.body).toContain('断开这台主机，再用 Mac 账号页「连接新设备」生成的配对链接重新配对');
    }
  });

  it('连不上中转、中转繁忙再久也不这样说：那不是这台主机的事', () => {
    for (const status of ['relay_unreachable', 'busy'] as const) {
      const view = connectionView(
        state({ status, connectedOnce: false, since: NOW - 10 * LONG_OFFLINE_MS, retryAt: NOW + 1000 }),
        NOW,
      );
      expect(noticeOf(view)?.disconnect).toBeUndefined();
    }
  });
});

describe('菜单那一行和连接页的说法', () => {
  it('菜单：经中转时带延迟，本机入口，推送通道断开', () => {
    expect(menuLine(state({ rttMs: 81.6 }), undefined)).toEqual({ tone: 'ok', label: '经中转 · 已连接', detail: '82 ms' });
    expect(menuLine(undefined, undefined)).toEqual({ tone: 'ok', label: '本机入口' });
    expect(menuLine(undefined, 'push')).toEqual({ tone: 'caution', label: '推送通道断开' });
    expect(menuLine(state({}), 'tunnel')).toEqual({ tone: 'caution', label: '正在重新连接' });
    expect(menuLine(state({ status: 'relay_unreachable', stopped: true }), 'tunnel')).toEqual({
      tone: 'danger',
      label: '连不上中转服务',
    });
    expect(menuLine(state({ status: 'version_blocked' }), undefined)).toEqual({ tone: 'caution', label: '版本不一致' });
  });

  it('延迟只在连着、这条隧道回过 ping 时有', () => {
    expect(latency(state({}))).toBeUndefined();
    expect(latency(state({ rttMs: 12 }))).toBe('12 ms');
    expect(latency(state({ status: 'reconnecting', rttMs: 12 }))).toBeUndefined();
  });

  it('状态带持续时间：连着从这次连上起，断着从这次断开起', () => {
    expect(statusSince(state({ connectedAt: NOW - 12 * 60_000 }), false, NOW)).toBe('已连接 12 分钟');
    expect(statusSince(state({ status: 'host_offline', downSince: NOW - 30_000 }), false, NOW)).toBe(
      'Mac 现在不在线 不到 1 分钟',
    );
    expect(statusSince(state({ connectedAt: NOW - 60_000 }), true, NOW)).toBe('正在重新连接');
  });

  it('这次打开以来：几次、最近一次的时间和原因；没有就说没有断开过', () => {
    expect(dropHistory(state({}), NOW)).toEqual(['没有断开过']);
    expect(
      dropHistory(state({ reconnects: 2, lastEnd: { status: 'host_offline', at: NOW - 3 * 60_000 } }), NOW),
    ).toEqual(['重连了 2 次', '3 分钟前 · Mac 不在线']);
    expect(dropHistory(state({ reconnects: 1, lastEnd: { status: 'reconnecting', at: NOW } }), NOW)[1]).toBe(
      '刚刚 · 连接中断',
    );
  });

  it('推送通道', () => {
    expect((['open', 'connecting', 'closed'] as const).map(pushLabel)).toEqual(['已连接', '连接中', '断开']);
  });
});

describe('结果未确认', () => {
  it('和连接状态无关，单独提示；重连后已经重新读过', () => {
    expect(unknownNotice(state({ unknown: 0 }))).toBeUndefined();
    expect(unknownNotice(state({ unknown: 1 }))).toMatchObject({
      title: '结果未确认',
      action: { kind: 'acknowledge', label: '知道了' },
    });
    expect(unknownNotice(state({ unknown: 3 }))!.body).toContain('3 个操作');
  });
});

describe('退出登录之后怎么说（审阅第 5 条）', () => {
  it('这台设备上清掉了、Mac 也结束了：什么都不用说', () => {
    expect(logoutOutcome({ local: 'cleared', host: 'ended' })).toEqual({ kind: 'done' });
  });

  it('这台设备上清掉了、Mac 没收到：登录页说已在这台设备上退出，Mac 上的这次登录要到期才失效，写明为什么没收到', () => {
    const outcome = logoutOutcome({ local: 'cleared', host: 'not_sent', reason: 'Atlas 现在不在线' });
    expect(outcome).toMatchObject({ kind: 'done', notice: { title: '已在这台设备上退出' } });
    const { body } = (outcome as { notice: { body: string } }).notice;
    expect(body).toContain('Mac 没有收到退出请求（Atlas 现在不在线）');
    expect(body).toContain('要到期才失效');
    expect(body).toContain('这台设备上已经不留它');
  });

  it('这台设备上清掉了、不知道 Mac 收没收到：说可能还有效', () => {
    const outcome = logoutOutcome({ local: 'cleared', host: 'unknown' });
    expect(outcome).toMatchObject({ kind: 'done', notice: { title: '已在这台设备上退出' } });
    expect((outcome as { notice: { body: string } }).notice.body).toMatch(/不知道 Mac 有没有收到.*可能/);
  });

  it('这台设备上没清掉、但 Mac 结束了：照样退出，说留下的那份已经不能用', () => {
    const outcome = logoutOutcome({ local: 'failed', host: 'ended' });
    expect(outcome).toMatchObject({ kind: 'done', notice: { title: 'Mac 已经结束了这次登录' } });
    expect((outcome as { notice: { body: string } }).notice.body).toMatch(/没能清除.*不能再用/);
  });

  it('这台设备上没清掉、Mac 也没结束：不算退出，菜单里说清楚还是登录状态', () => {
    expect(logoutOutcome({ local: 'failed', host: 'not_sent', reason: 'Atlas 现在不在线' })).toEqual({
      kind: 'failed',
      title: '这台设备上的登录没能清除',
      detail: '浏览器不让改本地存储，Mac 也没有收到退出请求（Atlas 现在不在线）：这台设备仍是登录状态。稍后再退出一次。',
    });
    expect(logoutOutcome({ local: 'failed', host: 'unknown' })).toMatchObject({
      kind: 'failed',
      detail: expect.stringMatching(/不知道 Mac 有没有收到.*可能仍是登录状态/),
    });
  });
});

describe('登录页在连接收不了请求时（Mac 不在线时退出，审阅后的重复提示）', () => {
  it('主机不在线：一句人话说什么时候能登录，带主机名，不是 network_error', () => {
    expect(loginWait(state({ status: 'host_offline' }))).toBe('Atlas 回来后才能登录');
    expect(loginWait(state({ status: 'host_offline', hostName: null }))).toBe('你的 Mac 回来后才能登录');
    expect(loginWait(state({ status: 'host_offline', hostName: '书房' }))).toBe('书房回来后才能登录');
  });

  it('中转不可达、繁忙、正在连接：各说各的', () => {
    expect(loginWait(state({ status: 'relay_unreachable' }))).toBe('连上中转服务后才能登录');
    expect(loginWait(state({ status: 'busy' }))).toBe('中转服务不忙了才能登录');
    expect(loginWait(state({ status: 'reconnecting' }))).toBe('连上 Atlas 后才能登录');
    expect(loginWait(state({ status: 'connecting' }))).toBe('连上 Atlas 后才能登录');
  });

  it('连接收得了请求（连着、等登录）或是整页的状态：没有这句，照常显示', () => {
    for (const status of ['connected', 'auth_required', 'identity_failed', 'version_blocked', 'unpaired'] as const)
      expect(loginWait(state({ status })), status).toBeUndefined();
  });
});

describe('直连连不上（kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md「直连不通时」）', () => {
  const BODY =
    '这台设备到不了 Mac 的 Tailscale 地址。可能是这台设备的 Tailscale 没开或不在同一个 tailnet、代理软件接管了 ts.net 的解析，也可能是 Mac 关机、睡眠了，或者 Mac 上关闭了直连。在 Chrome 里拒绝过「访问本地网络」的话，到网站设置里允许后再试。会自动重试，也可以改用中转。';

  it('只有一种说法：标题、正文，现在重试和改用中转两个动作；写着多久后自动重试', () => {
    const notice = noticeOf(
      connectionView(state({ status: 'direct_unreachable', path: 'direct', connectedOnce: false, retryAt: NOW + 4200 }), NOW),
    );
    expect(notice).toEqual({
      tone: 'caution',
      title: '直连连不上 Atlas',
      body: BODY,
      retry: '5 秒后自动重试',
      action: { kind: 'retry', label: '现在重试' },
      relay: '改用中转',
    });
  });

  it('打开页面就连不上是整页；用着用着断了是浮层，页面照常', () => {
    const page = connectionView(state({ status: 'direct_unreachable', path: 'direct', connectedOnce: false }), NOW);
    expect(page.place).toBe('page');
    const app = connectionView(state({ status: 'direct_unreachable', path: 'direct', connectedOnce: true }), NOW);
    expect(app).toMatchObject({ place: 'app', banner: { title: '直连连不上 Atlas', relay: '改用中转' } });
  });

  it('不知道主机名时说「你的 Mac」', () => {
    const notice = noticeOf(connectionView(state({ status: 'direct_unreachable', hostName: null, connectedOnce: false }), NOW));
    expect(notice?.title).toBe('直连连不上你的 Mac');
  });

  it('请求被挡下、登录页、状态、断开记录各有这个状态的说法', () => {
    expect(refusalReason({ status: 'direct_unreachable', hostName: 'Atlas' })).toBe('直连连不上 Atlas');
    expect(loginWait({ status: 'direct_unreachable', hostName: 'Atlas' })).toBe('直连连上 Atlas 后才能登录');
    expect(statusLabel('direct_unreachable')).toBe('直连连不上');
    expect(dropHistory(state({ reconnects: 1, lastEnd: { status: 'direct_unreachable', at: NOW } }), NOW)[1]).toBe(
      '刚刚 · 直连连不上',
    );
  });

  it('正在连接的正文按连接方式说', () => {
    const connecting = (path: 'relay' | 'direct') =>
      noticeOf(connectionView(state({ status: 'connecting', path, connectedOnce: false, since: NOW - 3000 }), NOW));
    expect(connecting('relay')?.body).toBe('经中转连接这台 Mac，并核对它的身份。');
    expect(connecting('direct')?.body).toBe('经 Tailscale 直连这台 Mac，并核对它的身份。');
  });

  it('菜单的连接行带上连接方式', () => {
    expect(menuLine(state({ path: 'direct', rttMs: 11.6 }), undefined)).toEqual({
      tone: 'ok',
      label: '直连 · 已连接',
      detail: '12 ms',
    });
    expect(menuLine(state({ path: 'relay', rttMs: 108 }), undefined)).toEqual({
      tone: 'ok',
      label: '经中转 · 已连接',
      detail: '108 ms',
    });
    expect(menuLine(state({ status: 'direct_unreachable', path: 'direct' }), 'tunnel')).toEqual({
      tone: 'caution',
      label: '直连连不上',
    });
  });
});

describe('连接页上正在切换', () => {
  it('切换途中说正在换到哪一种、连上后才换；没在切换时什么都不说', () => {
    expect(switchingLine(state({ switching: 'direct' }))).toBe('正在切换到直连，连上后自动换过去');
    expect(switchingLine(state({ path: 'direct', switching: 'relay' }))).toBe('正在切换到中转，连上后自动换过去');
    expect(switchingLine(state({}))).toBeUndefined();
  });
});
