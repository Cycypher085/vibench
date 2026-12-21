import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { AdminContext } from './context.ts';
import { SERVICES, type ServiceName } from './launchd.ts';
import { logOf } from './services.ts';

const LIMIT = 256 * 1024;
const MINUTE = 60_000;
// macOS sys/fcntl.h. Bun exposes O_NOFOLLOW (last component) but not O_NOFOLLOW_ANY.
const NO_LINKS = process.platform === 'darwin' ? 0x20000000 : constants.O_NOFOLLOW;

function tail(ctx: AdminContext, service: ServiceName): Buffer {
  const path = join(realpathSync.native(ctx.home), 'logs', basename(logOf(ctx, service)));
  if (!lstatSync(ctx.paths.logs).isDirectory()) throw new Error();
  const before = lstatSync(path);
  if (!before.isFile()) throw new Error();
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | NO_LINKS);
  try {
    const file = fstatSync(fd);
    if (!file.isFile() || file.dev !== before.dev || file.ino !== before.ino) throw new Error();
    const start = Math.max(0, file.size - LIMIT);
    const buf = Buffer.alloc(file.size - start);
    const length = readSync(fd, buf, 0, buf.length, start);
    const after = lstatSync(path);
    if (length !== buf.length || after.dev !== file.dev || after.ino !== file.ino || after.size < file.size)
      throw new Error();
    // A tail starting mid-file may start inside a message. Neither boundary fragment is trustworthy.
    const first = start ? buf.indexOf(10) + 1 : 0;
    if (start && !first) return Buffer.alloc(0);
    return buf.subarray(first, buf.lastIndexOf(10) + 1);
  } finally {
    closeSync(fd);
  }
}

function timestamp(value: unknown): number | undefined {
  if (typeof value !== 'string' || value.length !== 24) return;
  const ms = Date.parse(value);
  if (Number.isFinite(ms) && new Date(ms).toISOString() === value) return ms;
}

// service-run prefixes stderr with ERR. Both loggers write warnings to stderr.
// Validate the whole record, never search arbitrary text or nested fields for a message.
function category(service: ServiceName, text: string, now: number): string | undefined {
  if (!text.startsWith('ERR ')) return;
  const body = text.slice(4);
  if (service === 'server') {
    if (!body.startsWith('{')) return;
    const row = JSON.parse(body);
    const time = timestamp(row.ts);
    if (time === undefined || time > now || row.level !== 'warn') return;
    if (row.message === 'dispatcher connection timed out') return '设备连接超时';
    if (row.message === 'result without a pending command') return '收到无对应请求的结果';
    return;
  }
  const time = timestamp(body.slice(0, 24));
  if (time === undefined || time > now || !body.startsWith(' WARN ', 24)) return;
  const message = body.slice(30);
  const at = message.indexOf(' {');
  if (at >= 0) JSON.parse(message.slice(at + 1));
  switch (at < 0 ? message : message.slice(0, at)) {
    case 'no welcome from the server, reconnecting':
      return '设备握手超时';
    case 'disconnected':
      return '设备连接断开';
    case 'result dropped, the connection is gone':
      return '连接已断，结果未送出';
  }
}

interface Group {
  minute: number;
  label: string;
  count: number;
  latest: number;
}

function eventLine(group: Group): string {
  const age = group.minute ? '约 ' + group.minute + ' 分钟前' : '不到 1 分钟前';
  return age + '　' + group.label + ' × ' + group.count;
}

/** The two files and each untrusted record fail independently. Only bounded counters and labels leave here. */
export function eventSummary(ctx: AdminContext, now: number) {
  const lines = ['', '[主机事件 · 最近 10 分钟 · 可能涉及其他项目]'];
  const groups = new Map<string, Group>();
  let read = false;
  for (const service of SERVICES) {
    const name = service === 'server' ? '主服务' : '设备服务';
    let data;
    try {
      data = tail(ctx, service);
      read = true;
    } catch {
      lines.push(name + '日志无法读取。');
      continue;
    }
    const initial = groups.size;
    let oldest = 0;
    let skipped = false;
    for (const line of data.toString('utf8').split('\n')) {
      if (!line) continue;
      if (line[24] !== ' ' || Buffer.byteLength(line) > 16384 || line.includes('\uFFFD')) {
        skipped = true;
        continue;
      }
      const at = timestamp(line.slice(0, 24));
      if (at === undefined || at > now) {
        skipped = true;
        continue;
      }
      const minute = Math.floor((now - at) / MINUTE);
      oldest = Math.max(oldest, minute);
      if (minute >= 10) continue;
      let kind;
      try {
        kind = category(service, line.slice(25), now);
      } catch {
        skipped = true;
        continue;
      }
      if (!kind) continue;
      const label = name + ' · ' + kind;
      const key = minute + label;
      const group = groups.get(key) ?? { minute, label, count: 0, latest: at };
      group.count++;
      group.latest = Math.max(group.latest, at);
      groups.set(key, group);
    }
    if (oldest < 10) {
      lines.push(
        name +
          (oldest
            ? '仅覆盖最近 ' + oldest + ' 分钟，较早的记录未取得。'
            : '日志覆盖不全，无法确认最近 10 分钟的记录。'),
      );
    }
    if (skipped) lines.push(name + '已跳过格式或时间异常的记录。');
    if (groups.size === initial) lines.push(name + '未识别到已知事件。');
  }
  const ordered = [...groups.values()].sort((a, b) => a.latest - b.latest);
  if (ordered.length > 20) lines.push('仅列出最近 20 组，已省略较早的事件。');
  lines.push(...ordered.slice(-20).map(eventLine), '只统计可读取记录中已知的五类故障。');
  return { lines, read };
}
