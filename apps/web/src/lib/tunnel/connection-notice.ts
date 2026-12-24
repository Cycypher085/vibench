import { WEB_BUILD } from '../web-build.ts';
import { formatSpan, formatWhen } from '../format.ts';
import type { StreamState } from '../stream.ts';
import type { ChannelEnd } from './channel.ts';
import type { ConnectionState, ConnectionStatus, LogoutResult } from './connection.ts';

// What the hosted page shows for its connection (kb/plans/2026-10-29-hosted-pwa-relay/index.md PRD 功能 4,
// tunnel-spec「Web 连接、凭据和错误语义」): each state says what it is and what can be done, never one
// 网络错误 for all. Before the app was ever shown for this pairing, a state that keeps it from the host
// takes the whole page; once shown, the page stays and the notice floats over it (when and for how
// long: lib/connection-signal.ts). Not knowing whether a write went through is its own notice,
// whatever the connection is doing now. The push channel's words, the menu's line and the connection
// page's are here too.

export interface ConnectionNotice {
  tone: 'caution' | 'danger';
  title: string;
  body: string;
  /** When the connection tries again by itself. */
  retry?: string;
  /** `recheck`: the host's identity, tried again with the same pinned key (the connection's `retry({ identity })`). */
  action?: { kind: 'retry' | 'recheck' | 'disconnect' | 'reload' | 'acknowledge'; label: string };
  /** A second way out besides `action`, its label: 断开这台主机 (or 断开并重新配对), asked to confirm first. */
  disconnect?: string;
  /** Another way out besides `action`, its label: 改用中转, the connection's `usePath('relay')`. */
  relay?: string;
}

/** How the page reaches its host, or what is wrong with it. */
export interface MenuLine {
  tone: 'ok' | 'caution' | 'danger';
  label: string;
  detail?: string;
}

export type ConnectionView =
  | { place: 'unpaired' }
  | { place: 'loading' }
  | { place: 'page'; notice: ConnectionNotice }
  /** The versions differ before the app was shown: the version notice over a page of its own. */
  | { place: 'version' }
  | { place: 'app'; banner?: ConnectionNotice };

/** 「正在连接」 shows once connecting has gone on this long. */
const CONNECTING_QUIET_MS = 3000;

/**
 * Not online this long without a break, the host may not come back under this pairing: the relay
 * says host_offline for a host ID it does not know as for one away (A4-I 低 2), and a Mac that joined
 * the relay again has a new one, one taken off the relay none. The notice stops saying 不用操作.
 */
export const LONG_OFFLINE_MS = 2 * 60_000;

const RETRY_NOW = { kind: 'retry' as const, label: '现在重试' };

export const RECONNECTING: ConnectionNotice = { tone: 'caution', title: '正在重新连接…', body: '' };
/** The push channel alone away, on either entrance. */
export const PUSH_AWAY: ConnectionNotice = { tone: 'caution', title: '推送通道断开了，页面可能不是最新的', body: '' };
export const RECONNECTED: ConnectionNotice = { tone: 'caution', title: '已重新连接', body: '' };

/** The host's name inside Chinese text: a space on the side where it meets the Chinese with a Latin letter or digit. */
function named(name: string): { lead: string; trail: string; name: string } {
  return { lead: /^[A-Za-z0-9]/.test(name) ? ' ' : '', trail: /[A-Za-z0-9]$/.test(name) ? ' ' : '', name };
}

export function connectionView(state: ConnectionState, now: number): ConnectionView {
  const host = named(state.hostName ?? '你的 Mac');
  const retry =
    state.retryAt === undefined ? undefined : `${Math.max(1, Math.ceil((state.retryAt - now) / 1000))} 秒后自动重试`;
  switch (state.status) {
    case 'unpaired':
      return { place: 'unpaired' };
    case 'connecting':
      if (now - state.since < CONNECTING_QUIET_MS) return { place: 'loading' };
      return {
        place: 'page',
        notice: {
          tone: 'caution',
          title: `正在连接${host.lead}${host.name}…`,
          body:
            state.path === 'direct'
              ? '经 Tailscale 直连这台 Mac，并核对它的身份。'
              : '经中转连接这台 Mac，并核对它的身份。',
        },
      };
    case 'identity_failed':
      return {
        place: 'page',
        notice: {
          tone: 'danger',
          title: `无法验证${host.lead}${host.name}${host.trail}的身份`,
          body: '连上的一方拿不出配对时的那把公钥。可能是 Mac 重装了系统或换了密钥，也可能有人在冒充它，或者中转传错了数据，所以不会自动信任新的身份，配对资料也原样留着。可以先用原来的公钥再试一次；还是不行，再断开，到 Mac 上生成新的配对链接重新配对。',
          // A relay can break one handshake (C-O4): trying the same key again trusts nothing new.
          action: { kind: 'recheck', label: '用原来的公钥再试一次' },
          disconnect: '断开并重新配对',
        },
      };
    case 'storage_failed':
      return {
        place: 'page',
        notice: {
          tone: 'danger',
          title: '读不到这台设备上的配对资料',
          body: '浏览器没有让这个网页使用本地存储（例如无痕浏览，或存储空间已满）。配对资料和登录只存在这台设备上，读不到就连不上 Mac。',
          action: { kind: 'reload', label: '刷新页面' },
        },
      };
    case 'disconnect_failed':
      return {
        place: 'page',
        notice: {
          tone: 'danger',
          title: '断开没有完成',
          body: '页面上的数据已经清掉，连接也断了，但浏览器没让清掉这台设备上的配对资料（例如存储出了问题）。在清掉之前，这个网页不会再用它连接。刷新页面会再试一次。',
          action: { kind: 'reload', label: '刷新页面再试一次' },
        },
      };
    case 'host_offline':
    case 'relay_unreachable':
    case 'direct_unreachable':
    case 'busy': {
      const notice = waiting(state, host, retry, now);
      // Once shown the page stays, the relay refusing this page included: it says to reload, over the page.
      return state.connectedOnce ? { place: 'app', banner: notice } : { place: 'page', notice };
    }
    case 'reconnecting':
      return { place: 'app', banner: RECONNECTING };
    case 'version_blocked':
      return state.connectedOnce ? { place: 'app' } : { place: 'version' };
    case 'connected':
    case 'auth_required':
      return { place: 'app' };
  }
}

/** Away from the host and trying again by itself (or, refused by the relay's protocol, not). */
function waiting(
  state: ConnectionState,
  host: ReturnType<typeof named>,
  retry: string | undefined,
  now: number,
): ConnectionNotice {
  if (state.status === 'host_offline' && now - state.since >= LONG_OFFLINE_MS)
    return {
      tone: 'caution',
      title: `${host.name}${host.trail}现在不在线`,
      body: '已经连不上好一阵了。Mac 关机、睡眠或断网的话，它回来后会自动连上。如果它重新加入过中转、或者被移出了中转，这台设备就再也连不上它：断开这台主机，再用 Mac 账号页「连接新设备」生成的配对链接重新配对。',
      retry,
      action: RETRY_NOW,
      disconnect: '断开这台主机',
    };
  if (state.status === 'host_offline')
    return {
      tone: 'caution',
      title: `${host.name}${host.trail}现在不在线`,
      body: WEB_BUILD.appName
        ? '请确认 Mac 保持唤醒、联网，配对窗口仍在运行。这里会自动重试。'
        : 'Mac 可能关机、睡眠或断网了，也可能 Vibench 没在运行。会自动重试，不用操作。',
      retry,
      action: RETRY_NOW,
    };
  if (state.status === 'direct_unreachable')
    // One notice for every reason (关键决策 11): the device cannot tell them apart.
    return {
      tone: 'caution',
      title: `直连连不上${host.lead}${host.name}`,
      body: '这台设备到不了 Mac 的 Tailscale 地址。可能是这台设备的 Tailscale 没开或不在同一个 tailnet、代理软件接管了 ts.net 的解析，也可能是 Mac 关机、睡眠了，或者 Mac 上关闭了直连。在 Chrome 里拒绝过「访问本地网络」的话，到网站设置里允许后再试。会自动重试，也可以改用中转。',
      retry,
      action: RETRY_NOW,
      relay: '改用中转',
    };
  if (state.status === 'busy')
    return {
      tone: 'caution',
      title: '中转服务暂时繁忙',
      body: '连接的设备太多或太频繁，稍后会自动重试。',
      retry,
      action: RETRY_NOW,
    };
  if (state.stopped)
    return {
      tone: 'danger',
      title: '连不上中转服务',
      body: '中转服务不认这个网页的连接方式，多半是网页旧了。刷新页面拿到最新的网页后再试。',
      action: { kind: 'reload', label: '刷新页面' },
    };
  return {
    tone: 'caution',
    title: '连不上中转服务',
    body: WEB_BUILD.relayGateway
      ? '网页已打开，长连接还没建立。可切换 Wi-Fi 和蜂窝网络，页面会自动重试。'
      : '可能是这台设备的网络有问题，也可能是中转服务出了故障。会自动重试。',
    retry,
    action: RETRY_NOW,
  };
}

/**
 * Why the connection could not take a request just now, in its notice's words: what a page's fault
 * says under its own title (读不到这个 Issue), the same as the notice at the top.
 */
export function refusalReason(state: Pick<ConnectionState, 'status' | 'hostName'>): string {
  const host = named(state.hostName ?? '你的 Mac');
  switch (state.status) {
    case 'host_offline':
      return `${host.name}${host.trail}现在不在线`;
    case 'relay_unreachable':
      return '连不上中转服务';
    case 'direct_unreachable':
      return `直连连不上${host.lead}${host.name}`;
    case 'busy':
      return '中转服务暂时繁忙';
    case 'identity_failed':
      return `无法验证${host.lead}${host.name}${host.trail}的身份`;
    case 'storage_failed':
      return '读不到这台设备上的配对资料';
    case 'disconnect_failed':
      return '断开没有完成';
    case 'unpaired':
      return '这台设备还没有配对主机';
    case 'version_blocked':
      return '主机与网页的版本不一致';
    case 'connecting':
      return `正在连接${host.lead}${host.name}`;
    case 'reconnecting':
      return '正在重新连接';
    case 'connected':
    case 'auth_required':
      return '与主机的连接断了';
  }
}

/**
 * The login page while the connection cannot take a request (the host offline, the relay out of
 * reach or busy, connecting again): when logging in can happen, said in place of the login methods'
 * fault (network_error), which only repeated the notice at the top. Undefined when the connection
 * can take one, or the state has a page of its own.
 */
export function loginWait(state: Pick<ConnectionState, 'status' | 'hostName'>): string | undefined {
  const host = named(state.hostName ?? '你的 Mac');
  switch (state.status) {
    case 'host_offline':
      return `${host.name}${host.trail}回来后才能登录`;
    case 'relay_unreachable':
      return '连上中转服务后才能登录';
    case 'busy':
      return '中转服务不忙了才能登录';
    case 'direct_unreachable':
      return `直连连上${host.lead}${host.name}${host.trail}后才能登录`;
    case 'connecting':
    case 'reconnecting':
      return `连上${host.lead}${host.name}${host.trail}后才能登录`;
    default:
      return undefined;
  }
}

/** What the host said ended a stream (its error code, or why it cancelled it). */
const HOST_ENDS: Record<string, string> = {
  internal_error: '主机处理时出错',
  timeout: '主机处理超时',
  request_limit: '主机同时处理的请求太多',
  route_not_allowed: '这个地址不能经隧道访问',
  limit: '超出了主机的限额',
  aborted: '主机取消了这个请求',
};

/**
 * Why an answer stopped coming before its end, its code after it: the host's own word for the stream
 * when it gave one, else how the tunnel ended. Never 连不上主机 for an answer the host was sending.
 */
export function cutReason(host: string | undefined, end: ChannelEnd | undefined): string {
  if (host !== undefined) return `${HOST_ENDS[host] ?? '主机处理时出错'}（${host}）`;
  if (end === undefined) return '与主机的连接断了';
  const code = end.kind === 'relay_error' ? end.code : end.kind;
  return `${code === 'rate_limited' || code === 'capacity' ? '中转服务限流，断开了连接' : '与主机的连接断了'}（${code}）`;
}

/** Writes sent whose outcome is unknown: said apart from the connection, until the user has read it. */
export function unknownNotice(state: ConnectionState): ConnectionNotice | undefined {
  if (state.unknown === 0) return undefined;
  const what = state.unknown === 1 ? '刚才的操作' : `刚才的 ${state.unknown} 个操作`;
  return {
    tone: 'caution',
    title: '结果未确认',
    body: `${what}发出后连接断了，不知道主机有没有执行。没有自动重发；重新连上后已经重新读取，请以页面上的状态为准，需要的话再做一次。`,
    action: { kind: 'acknowledge', label: '知道了' },
  };
}

/** What follows 退出登录 on the hosted page (security review 5): done, maybe with a notice on the login page; or not done, said in the menu. */
export type LogoutOutcome =
  | { kind: 'done'; notice?: { title: string; body: string } }
  | { kind: 'failed'; title: string; detail: string };

/**
 * The login is gone from this device, or the host has ended it: logged out, and the login page says
 * what the host did not hear. Neither: not logged out, and the menu says why. Never 已退出 for a login
 * that still works from this device.
 */
export function logoutOutcome(result: LogoutResult): LogoutOutcome {
  const unheard =
    result.host === 'not_sent'
      ? `Mac 没有收到退出请求（${result.reason}）`
      : result.host === 'unknown'
        ? '不知道 Mac 有没有收到退出请求'
        : undefined;
  if (result.local === 'cleared') {
    if (!unheard) return { kind: 'done' };
    const still = result.host === 'not_sent' ? 'Mac 上的这次登录要到期才失效' : 'Mac 上的这次登录可能要到期才失效';
    return {
      kind: 'done',
      notice: {
        title: '已在这台设备上退出',
        body: `${unheard}，${still}。这台设备上已经不留它，别人用这个浏览器也登不进去。`,
      },
    };
  }
  if (!unheard)
    return {
      kind: 'done',
      notice: {
        title: 'Mac 已经结束了这次登录',
        body: '这台设备上的登录没能清除（浏览器不让改本地存储），但它已经不能再用了。',
      },
    };
  return {
    kind: 'failed',
    title: '这台设备上的登录没能清除',
    detail:
      result.host === 'not_sent'
        ? `浏览器不让改本地存储，${unheard.replace('Mac 没有', 'Mac 也没有')}：这台设备仍是登录状态。稍后再退出一次。`
        : `浏览器不让改本地存储，也${unheard}：这台设备可能仍是登录状态。稍后再退出一次。`,
  };
}

const STATUS_LABELS: Record<ConnectionStatus, string> = {
  unpaired: '还没有配对主机',
  connecting: '正在连接',
  connected: '已连接',
  auth_required: '已连接',
  reconnecting: '正在重新连接',
  host_offline: 'Mac 现在不在线',
  relay_unreachable: '连不上中转服务',
  direct_unreachable: '直连连不上',
  busy: '中转服务暂时繁忙',
  identity_failed: '身份验证失败',
  version_blocked: '版本不一致',
  storage_failed: '读不到配对资料',
  disconnect_failed: '断开没有完成',
};

/** The connection is up: connected, logged in or waiting for a login. */
export function isUp(status: ConnectionStatus): boolean {
  return status === 'connected' || status === 'auth_required';
}

/** What the tunnel is doing, in a few words. `away`: something says it is down though its status has not changed yet. */
export function statusLabel(status: ConnectionStatus, away = false): string {
  return away && isUp(status) ? STATUS_LABELS.reconnecting : STATUS_LABELS[status];
}

/** The connection page while a switch shakes hands: which way it goes to, and that it is not there yet. */
export function switchingLine(state: ConnectionState): string | undefined {
  if (state.switching === undefined) return undefined;
  return `正在切换到${state.switching === 'direct' ? '直连' : '中转'}，连上后自动换过去`;
}

export function connectionWay(tunnel: ConnectionState | undefined): string {
  if (!tunnel) return '本机访问';
  return tunnel.path === 'direct' ? '直连' : '经中转';
}

/**
 * The menu's connection line. `away`: which of the two the page is saying is down, so that a drop within
 * its two seconds is not said here either (lib/connection-signal.ts); undefined while it says none.
 */
export function menuLine(tunnel: ConnectionState | undefined, away: 'tunnel' | 'push' | undefined): MenuLine {
  if (away === 'push') return { tone: 'caution', label: '推送通道断开' };
  if (!tunnel) return { tone: 'ok', label: '本机入口' };
  if (away === 'tunnel') return { tone: tunnel.stopped ? 'danger' : 'caution', label: statusLabel(tunnel.status, true) };
  if (tunnel.status === 'version_blocked') return { tone: 'caution', label: statusLabel(tunnel.status) };
  const rtt = latency(tunnel);
  const way = connectionWay(tunnel);
  return { tone: 'ok', label: `${way} · 已连接`, ...(rtt ? { detail: rtt } : {}) };
}

/** The last round trip on the tunnel of now, once it has answered a ping. */
export function latency(tunnel: ConnectionState): string | undefined {
  return isUp(tunnel.status) && tunnel.rttMs !== undefined ? `${Math.round(tunnel.rttMs)} ms` : undefined;
}

/** The connection page's 状态: what it is and for how long (已连接 12 分钟). */
export function statusSince(tunnel: ConnectionState, offline: boolean, now: number): string {
  const label = statusLabel(tunnel.status, offline);
  const since = isUp(tunnel.status) && !offline ? tunnel.connectedAt : tunnel.downSince;
  return since === undefined ? label : `${label} ${formatSpan(now - since)}`;
}

const END_REASONS: Partial<Record<ConnectionStatus, string>> = {
  reconnecting: '连接中断',
  host_offline: 'Mac 不在线',
  busy: '中转服务繁忙',
  direct_unreachable: '直连连不上',
};

/** The connection page's 这次打开以来. */
export function dropHistory(tunnel: ConnectionState, now: number): string[] {
  const { reconnects, lastEnd } = tunnel;
  if (reconnects === 0 || !lastEnd) return ['没有断开过'];
  const when = formatWhen(new Date(lastEnd.at).toISOString(), new Date(now));
  return [`重连了 ${reconnects} 次`, `${when} · ${END_REASONS[lastEnd.status] ?? statusLabel(lastEnd.status)}`];
}

const PUSH_LABELS: Record<StreamState, string> = { open: '已连接', connecting: '连接中', closed: '断开' };

export function pushLabel(state: StreamState): string {
  return PUSH_LABELS[state];
}
