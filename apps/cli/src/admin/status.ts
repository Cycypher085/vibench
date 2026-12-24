// `vibench status [--json]` (spec 逻辑变动 status): the installed version and build, the two services
// (launchd's view, the last start, automatic restarts), the relay (relay.mjs status, 1.5 s), the devices and
// listeners the running Server reports (owner socket server_status), the latest upgrade snapshot and what
// backups/ and data/failed-* take, an upgrade cut short, and the unattended conditions with their fixes.
// `--json` is for scripts (deploy_all.sh reads the top-level `build`). Every part that cannot be read says
// why instead of failing the whole command.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readConfig } from './config.ts';
import type { AdminContext } from './context.ts';
import { LABELS, SERVICES, type ServiceName } from './launchd.ts';
import { readBuild, readRelease } from './manifest.ts';
import { APPLY_CODE, REVOKED } from './ops.ts';
import { relayStatus, type RelayStatus } from './node-admin.ts';
import { serverStatus, type ServerStatus } from './owner.ts';
import { linkedVersion, readMarker, type Marker } from './state.ts';
import { unattended, type UnattendedReport } from './unattended.ts';

interface ServiceStatus {
  loaded: boolean;
  /** launchctl's word for it (`running`, `not running`, …), when it knows the job. */
  state: string | null;
  pid: number | null;
  /** Automatic restarts since the last start someone asked for (run/restart/<service>). */
  autoRestarts: number;
  lastAutoRestart: string | null;
}

export interface HostStatus {
  permissionHolder: import('./owner.ts').PermissionReport['holder'] | null;
  home: string;
  version: string;
  channel: string | null;
  build: string | null;
  previous: string | null;
  interrupted: Marker | null;
  services: Record<ServiceName, ServiceStatus>;
  relay: RelayStatus | { error: string };
  server: ServerStatus | { error: string };
  snapshot: { path: string; at: string | null; bytes: number } | null;
  storage: { backupsBytes: number; failed: Array<{ path: string; bytes: number }> };
  unattended: UnattendedReport;
  warnings: string[];
}

/** Bytes under `path`, links not followed. */
function bytesOf(path: string): number {
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return stat.isSymbolicLink() ? 0 : stat.size;
  return readdirSync(path).reduce((sum, name) => sum + bytesOf(join(path, name)), 0);
}

const SNAPSHOT = /^\d{8}T\d{6}(\.\d{3})?Z-/;

function latestSnapshot(ctx: AdminContext): HostStatus['snapshot'] {
  const { backups } = ctx.paths;
  if (!existsSync(backups)) return null;
  const names = readdirSync(backups)
    .filter((name) => SNAPSHOT.test(name) && existsSync(join(backups, name, 'backup.json')))
    .sort();
  const name = names.at(-1);
  if (!name) return null;
  const dir = join(backups, name);
  let at: string | null = null;
  try {
    at = (JSON.parse(readFileSync(join(dir, 'backup.json'), 'utf8')) as { at?: string }).at ?? null;
  } catch {}
  return { path: dir, at, bytes: bytesOf(dir) };
}

function storage(ctx: AdminContext): HostStatus['storage'] {
  const { backups, data } = ctx.paths;
  const failed = existsSync(data)
    ? readdirSync(data)
        .filter((name) => name.startsWith('failed-'))
        .map((name) => ({ path: join(data, name), bytes: bytesOf(join(data, name)) }))
    : [];
  return { backupsBytes: existsSync(backups) ? bytesOf(backups) : 0, failed };
}

export function restartRecord(
  ctx: AdminContext,
  service: ServiceName,
): { autoRestarts: number; lastAutoRestart: string | null } {
  const file = join(ctx.paths.restart, service);
  if (!existsSync(file)) return { autoRestarts: 0, lastAutoRestart: null };
  const values = Object.fromEntries(
    readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split('=') as [string, string]),
  );
  const last = Number(values.last_auto_restart ?? 0);
  return {
    autoRestarts: Number(values.auto_restarts ?? 0),
    lastAutoRestart: last > 0 ? new Date(last * 1000).toISOString() : null,
  };
}

function serviceStatus(ctx: AdminContext, service: ServiceName): ServiceStatus {
  const printed = ctx.launchctl.print(LABELS[service]);
  return {
    loaded: ctx.services.loaded(service),
    state: printed?.state ?? null,
    pid: printed?.pid ?? null,
    ...restartRecord(ctx, service),
  };
}

export async function hostStatus(ctx: AdminContext): Promise<HostStatus> {
  const { paths } = ctx;
  const release = readRelease(paths.release);
  let build: string | null = null;
  try {
    build = readBuild(paths.build).build;
  } catch {}
  let warnings: string[] = [];
  try {
    warnings = readConfig(paths.config).warnings;
  } catch (error) {
    warnings = [(error as Error).message];
  }
  const server = await serverStatus(paths.relay, 1500).catch((error: Error) => ({ error: error.message }));
  return {
    permissionHolder: 'error' in server ? null : (server.devices.find((d) => d.loopback)?.permissions?.holder ?? null),
    home: ctx.home,
    version: release.version,
    channel: release.channel ?? null,
    build,
    previous: linkedVersion(paths.previous) ?? null,
    interrupted: readMarker(paths) ?? null,
    services: Object.fromEntries(SERVICES.map((service) => [service, serviceStatus(ctx, service)])) as Record<
      ServiceName,
      ServiceStatus
    >,
    relay: relayStatus(ctx, 1500),
    server,
    snapshot: latestSnapshot(ctx),
    storage: storage(ctx),
    unattended: unattended(ctx),
    warnings,
  };
}

const MB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

function serviceLine(service: ServiceName, s: ServiceStatus): string {
  const state = s.loaded ? `运行中${s.pid ? `（pid ${s.pid}）` : ''}` : '没有运行';
  const restarts = s.autoRestarts ? `，自动重启过 ${s.autoRestarts} 次（最近 ${s.lastAutoRestart ?? '未知'}）` : '';
  return `${service}：${state}${restarts}`;
}

function relayLine(relay: HostStatus['relay']): string {
  if ('error' in relay) return `中转：读不到（${relay.error}）`;
  if (relay.membership === 'joined')
    return `中转：已加入 ${relay.relayUrl ?? ''}，${relay.enabled ? relay.connection : '已关闭（vibench relay on 打开）'}`;
  if (relay.membership === 'revoked') return `中转：${REVOKED}`;
  return `中转：没有加入（vibench relay join，或在本机网页的「账号 → 连接新设备」继续）。${APPLY_CODE}`;
}

function serverLines(server: HostStatus['server']): string[] {
  if ('error' in server) return [`设备：读不到（${server.error}）`, `局域网入口：读不到（${server.error}）`];
  const devices = server.devices.map(
    (d) =>
      `  ${d.name}（${d.id}${d.loopback ? '，本机' : ''}）：${d.online ? '在线' : '离线'}，${d.version || '版本未知'}` +
      (d.readiness.state === 'ready'
        ? ''
        : `，${d.readiness.state}${d.readiness.reasons.length ? `：${d.readiness.reasons.map((r) => r.message).join('；')}` : ''}`),
  );
  const lan = server.listeners.lan;
  const lanLine = !lan
    ? '局域网入口：没有开（vibench config set server.web_bind <IP>）'
    : lan.listening
      ? `局域网入口：监听 http://${lan.host}:${lan.port}`
      : `局域网入口：没有监听上 ${lan.host}:${lan.port}（${lan.error ?? '原因未知'}）`;
  const entry = server.listeners.devices;
  const entryLine = !entry
    ? '子设备入口：没有开（vibench config set devices.bind <IP>）'
    : entry.listening
      ? `子设备入口：监听 ${entry.host}:${entry.port}`
      : `子设备入口：没有监听上 ${entry.host}:${entry.port}（${entry.error ?? '原因未知'}）`;
  return [
    `设备（库里已有 ${server.migrations} 条迁移）：${devices.length ? '' : '还没有'}`,
    ...devices,
    entryLine,
    lanLine,
  ];
}

export function renderStatus(s: HostStatus): string {
  const lines = [
    `Vibench ${s.version}（${s.channel ?? '未知'}通道，构建 ${s.build?.slice(0, 12) ?? '未知'}）`,
    `目录：${s.home}`,
    s.previous ? `上一个版本：${s.previous}（vibench rollback 回到它）` : '上一个版本：没有',
  ];
  if (s.interrupted)
    lines.push(
      `！上次的${s.interrupted.kind === 'upgrade' ? '升级' : '回滚'}（${s.interrupted.from} → ${s.interrupted.to}）在「${s.interrupted.phase}」中断了：运行 vibench upgrade --recover`,
    );
  lines.push(serviceLine('server', s.services.server), serviceLine('dispatcher', s.services.dispatcher));
  const update = 'error' in s.server ? undefined : s.server.update;
  if (update && (update.checkedAt !== null || update.error)) {
    const last =
      update.checkedAt === null ? '尚未成功检查' : '上次成功检查 ' + new Date(update.checkedAt).toISOString();
    const available = update.latest
      ? '可以更新到 ' + update.latest.version + '，运行 vibench upgrade'
      : update.error
        ? ''
        : '没有新版';
    lines.push('稳定版：' + [available, last, update.error].filter(Boolean).join('，'));
  }
  lines.push(relayLine(s.relay), ...serverLines(s.server));
  const permissions = 'error' in s.server ? null : s.server.devices.find((d) => d.loopback)?.permissions;
  if (permissions && s.permissionHolder?.path) {
    const names: Record<string, string> = {
      full_disk_access: '完全磁盘访问',
      accessibility: '辅助功能',
      screen_recording: '屏幕录制',
    };
    const missing = permissions.items.filter((i) => names[i.id] && i.status !== 'granted').map((i) => names[i.id]);
    lines.push(
      '授权记在 ' +
        s.permissionHolder.name +
        ' 名下（' +
        s.permissionHolder.path +
        '）' +
        (missing.length ? '，请在系统设置 → 隐私与安全性中检查并打开' + missing.join('、') : ''),
    );
  } else lines.push('授权记在谁名下：尚未查到');
  lines.push(
    s.snapshot
      ? `最近的升级快照：${s.snapshot.path}（${s.snapshot.at ?? '时间未知'}，${MB(s.snapshot.bytes)}）`
      : '最近的升级快照：没有',
    `backups/ 共 ${MB(s.storage.backupsBytes)}` +
      (s.storage.failed.length
        ? `；升级失败时留下的库 ${s.storage.failed.map((f) => `${f.path}（${MB(f.bytes)}）`).join('、')}，确认不要了可以删`
        : ''),
  );
  for (const warning of s.warnings) lines.push(`config.toml：${warning}`);
  const problems = s.unattended.problems;
  lines.push(problems.length ? '要处理：' : '无人值守的条件都满足。', ...problems.map((p) => `  - ${p}`));
  return lines.join('\n') + '\n';
}
