// Private, manual copy only. Never interpolate a probe's error or any open string from a status response.
import { existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { isVersion } from '../version.ts';
import type { AdminContext } from './context.ts';
import { eventSummary } from './diagnostic-events.ts';
import { LABELS, SERVICES } from './launchd.ts';
import { readRelease } from './manifest.ts';
import { serverStatus } from './owner.ts';
import { readMarker, type Marker, type Phase } from './state.ts';
import { restartRecord } from './status.ts';

const PHASES: Record<Phase, string> = {
  stopping: '停止服务',
  snapshotting: '创建快照',
  switching: '切换版本',
  starting: '启动服务',
  reverting: '恢复原版本',
};

function interruption(marker: Marker | undefined): string {
  if (marker === undefined) return '未发现中断的升级';
  if (
    !marker ||
    (marker.kind !== 'upgrade' && marker.kind !== 'rollback') ||
    typeof marker.phase !== 'string' ||
    !Object.hasOwn(PHASES, marker.phase)
  )
    return '升级标记无法读取';
  return (marker.kind === 'upgrade' ? '升级' : '回滚') + '未完成（' + PHASES[marker.phase] + '）';
}

function installation(version: string): string {
  if (version.length > 256 || !isVersion(version)) return '未知';
  const parts = version.split(/[-+]/, 1)[0]!.split('.').map(Number);
  return parts.every((n) => n <= 9999) ? ' ' + parts.join('.') : '未知';
}

function loadState(state: string | undefined): string {
  if (state === undefined) return '未加载 · 未运行';
  if (state === 'running') return '已加载 · 正在运行';
  if (state === 'not running' || state === 'waiting') return '已加载 · 未运行';
  return '已加载 · 运行状态未知';
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function listener(value: unknown): string {
  if (value === null) return '未开启';
  if (!record(value) || typeof value.listening !== 'boolean') return '监听状态未取得';
  return value.listening ? '监听成功' : '监听失败';
}

function readiness(value: unknown): string {
  if (!record(value)) return '就绪状态未知';
  switch (value.state) {
    case 'ready':
      return '已就绪';
    case 'pending':
      return '等待就绪';
    case 'blocked':
      return '就绪受阻';
    default:
      return '就绪状态未知';
  }
}

// Use the three suggested permissions, as in status. An unknown or missing result is never a denial.
const PERMISSIONS = { full_disk_access: '完全磁盘访问', accessibility: '辅助功能', screen_recording: '屏幕录制' };
const NO_PERMISSIONS = '缺失的系统授权未取得';

function permissions(value: unknown): string {
  if (!record(value) || !Array.isArray(value.items)) return NO_PERMISSIONS;
  const missing = [];
  let unknown = false;
  for (const [id, label] of Object.entries(PERMISSIONS)) {
    const matches = value.items.filter((item) => item?.id === id);
    const status = matches.length === 1 ? matches[0].status : undefined;
    if (status === 'denied' || status === 'not_determined') missing.push(label);
    else if (status !== 'granted') unknown = true;
  }
  if (!missing.length) return unknown ? NO_PERMISSIONS : '未发现缺失的建议系统授权';
  return '缺失的系统授权　' + missing.join('、') + (unknown ? ' · 部分授权状态未知' : '');
}

function serverLines(status: unknown): string[] {
  const listeners = record(status) && record(status.listeners) ? status.listeners : undefined;
  const devices = record(status) && Array.isArray(status.devices) ? status.devices : undefined;
  const local = devices?.filter((d) => d?.loopback === true);
  const device = local?.length === 1 ? local[0] : undefined;
  const others = devices?.filter((d) => d?.loopback !== true);
  const online =
    others && others.length <= 9999 && others.every((d) => d?.loopback === false && typeof d.online === 'boolean')
      ? '其他设备在线 ' + others.filter((d) => d.online).length + ' 台'
      : '其他设备在线数未取得';
  const here =
    typeof device?.online === 'boolean'
      ? (device.online ? '本机设备在线' : '本机设备离线') + ' · ' + readiness(device.readiness)
      : '本机设备状态未取得';
  return [
    !record(status)
      ? '主服务不可达 · 监听状态未取得'
      : '主服务可达 · 主服务' +
        listener(listeners?.server) +
        ' · 网页入口' +
        listener(listeners?.web) +
        ' · 子设备入口' +
        listener(listeners?.devices),
    here + ' · ' + online,
    permissions(device?.permissions),
  ];
}

function summary(lines: string[], events: boolean): string {
  const tail = [
    '----- 诊断摘要结束 -----',
    '请勿复制提示符、命令或原始日志。' + (events ? '' : '如需近期主机事件，另运行 vibench diagnostics --events。'),
    '把摘要与网页信息放在同一封邮件里，另写发生时间和时区，发给 vibench-support@intake.llc。',
    '邮件不保证保密，发送前请核对收件人和内容。',
  ];
  const head = ['仅供私下排查。请先检查，再复制两条标记之间的内容。', '----- 诊断摘要开始 -----'];
  const notice = '摘要过长，已省略部分内容。';
  let bytes = Buffer.byteLength([...head, ...lines, ...tail].join('\n') + '\n');
  if (bytes > 8192) {
    bytes += Buffer.byteLength(notice) + 1;
    while (bytes > 8192 && lines.length) bytes -= Buffer.byteLength(lines.pop()!) + 1;
    lines.push(notice);
  }
  return [...head, ...lines, ...tail].join('\n') + '\n';
}

/** Independent probe boundaries: a damaged installation must not suppress other evidence. */
export async function diagnostics(
  ctx: AdminContext,
  events: boolean,
  now = Date.now(),
  owner: (relay: string, timeout: number) => Promise<unknown> = serverStatus,
): Promise<string | undefined> {
  const { paths } = ctx;
  const installed = existsSync(paths.current);
  let available = existsSync(paths.upgrade);
  let version = '未知';
  let marker = '升级标记无法读取';
  try {
    if (lstatSync(paths.release, { throwIfNoEntry: false })?.isFile()) {
      version = installation(readRelease(paths.release).version);
      available ||= version !== '未知';
    }
  } catch {}
  try {
    if (!available && !installed) marker = '升级状态未取得';
    else {
      const file = lstatSync(paths.upgrade, { throwIfNoEntry: false });
      if (!file || file.isFile()) marker = interruption(readMarker(paths));
    }
  } catch {}
  const lines = [
    'Vibench 诊断 v1 · Mac · 仅供私下排查',
    new Date(now).toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
    '安装版本' + version + ' · ' + marker,
  ];
  for (const service of SERVICES) {
    let state = '加载和运行状态未取得';
    let restarts = '重启次数未知';
    try {
      const printed = ctx.launchctl.print(LABELS[service]);
      available ||= installed || printed !== undefined;
      state = loadState(printed?.state);
    } catch {}
    try {
      const file = lstatSync(join(paths.restart, service), { throwIfNoEntry: false });
      if (!file && installed) restarts = '重启 0 次';
      if (file?.isFile()) {
        const n = restartRecord(ctx, service).autoRestarts;
        if (Number.isSafeInteger(n) && n >= 0 && n <= 999999) {
          restarts = '重启 ' + n + ' 次';
          available = true;
        }
      }
    } catch {}
    lines.push((service === 'server' ? '主服务' : '设备服务') + '　' + state + ' · ' + restarts);
  }
  const status = await owner(paths.relay, 1500).catch(() => undefined);
  lines.push(...serverLines(status));
  if (events) {
    const logs = eventSummary(ctx, now);
    lines.push(...logs.lines);
    available ||= logs.read;
  } else lines.push('未选取主机事件，未读取日志。');
  return available || record(status) ? summary(lines, events) : undefined;
}
