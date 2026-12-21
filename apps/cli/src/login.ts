// Only loaded outside a Vibench session. Approval codes and URLs may be displayed;
// the device code and bearer token stay in the private credentials file.
import {
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { isIPv4 } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type { CliAuthorizationResponse, CliClient, CliPollResponse } from '@vibench/http';
import { api, CliError, REQUEST_TIMEOUT_MS, RequestTimeout, refusal, send } from './client.ts';
import { clientAccess } from './client-mode.ts';
import { renderIdentity } from './render.ts';

type Credential = { token: string } | { pending: CliAuthorizationResponse };
type Credentials = Record<string, Credential>;
export const credentialsPath = () =>
  join(process.env.VIBENCH_CONFIG_DIR || join(homedir(), '.config/vibench'), 'credentials.json');

export function readCredentials(path: string): Credentials {
  if (!existsSync(path)) return {};
  const text = readFileSync(path, 'utf8');
  let entries: Credentials;
  // JSON parser errors may quote their input, including a token.
  try {
    entries = JSON.parse(text);
  } catch {
    throw new CliError(`无法解析凭据文件 ${path}`);
  }
  if (
    !entries ||
    typeof entries !== 'object' ||
    Array.isArray(entries) ||
    !Object.values(entries).every(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        ('token' in entry
          ? typeof entry.token === 'string' && entry.token.length > 0
          : entry.pending &&
            typeof entry.pending.deviceCode === 'string' &&
            typeof entry.pending.userCode === 'string' &&
            Number.isFinite(Date.parse(entry.pending.expiresAt)) &&
            entry.pending.intervalSeconds > 0),
    )
  ) {
    throw new CliError(`凭据文件格式有误：${path}`);
  }
  return entries;
}

function save(path: string, entries: Credentials): void {
  if (Object.keys(entries).length === 0) {
    rmSync(path, { force: true });
    return;
  }
  const temp = path + '.' + crypto.randomUUID();
  try {
    writeFileSync(temp, JSON.stringify(entries, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

/** The CLI ships for Darwin. O_EXLOCK acquires flock(2) atomically on open and the kernel
 * releases it even on SIGKILL. Use a stable sibling inode: save() replaces credentials.json. */
async function withCredentials(path: string, action: (entries: Credentials) => Promise<void>) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  await withCredentialLock(path, () => action(readCredentials(path)), false);
}

export async function withCredentialLock(path: string, action: (fd: number) => Promise<void>, noFollow = true) {
  const O_EXLOCK = 0x20; // Darwin <sys/fcntl.h>; node:fs does not export this flag.
  const flags =
    constants.O_CREAT | constants.O_RDWR | constants.O_NONBLOCK | O_EXLOCK | (noFollow ? constants.O_NOFOLLOW : 0);
  let fd: number;
  try {
    fd = openSync(path + '.lock', flags, 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EAGAIN')
      throw new CliError('其他终端正在登录或退出，等该命令结束后再试');
    throw error;
  }
  try {
    await action(fd);
  } finally {
    closeSync(fd);
  }
}

export const loginNeeded = () => new CliError('未登录，请运行 vibench login；指定 Server 可加 --server <地址>');

export async function logout(path: string, url: string): Promise<void> {
  await withCredentials(path, async (entries) => {
    const entry = entries[url];
    if (!entry || !('token' in entry)) throw loginNeeded();
    const reply = await send(clientAccess(url, entry.token), { method: 'POST', path: '/api/cli/logout' });
    if (reply.status !== 204 && reply.status !== 401) throw refusal(reply, true);
    delete entries[url];
    save(path, entries);
    process.stdout.write(`已退出 ${url}。\n`);
  });
}

/** Only for deciding which browser links to display. URL normalizes IP literals. */
function loopbackUrl(url: string): boolean {
  const host = new URL(url).hostname.replace(/\.$/, '');
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '[::1]' ||
    (isIPv4(host) && host.startsWith('127.')) ||
    /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host)
  );
}

function showAuthorization(pending: CliAuthorizationResponse, server: string): void {
  const lines = [`验证码：${pending.userCode}`];
  const local = loopbackUrl(server);
  const { localUrl, hostedUrl } = pending;
  if (local && localUrl) lines.push(`本机浏览器：${localUrl}`);
  if (hostedUrl) {
    if (!loopbackUrl(hostedUrl)) lines.push(`手机（托管 Web）：${hostedUrl}`);
    else if (local && hostedUrl !== localUrl) lines.push(`本机浏览器：${hostedUrl}`);
  }
  lines.push('请核对验证码后批准，也可在 Web 账号页输入验证码。');
  process.stdout.write(lines.join('\n') + '\n');
}

export async function login(path: string, url: string, name: string, wait: number, fresh: boolean): Promise<void> {
  await withCredentials(path, async (entries) => {
    const entry = entries[url];
    if (entry && 'token' in entry) {
      const current = await send(clientAccess(url, entry.token), { method: 'GET', path: '/api/cli/whoami' });
      if (current.status === 200) {
        process.stdout.write(renderIdentity(url, current.body as CliClient));
        return;
      }
      if (current.status !== 401) throw refusal(current, true);
    }
    const access = clientAccess(url);
    let pending = entry && 'pending' in entry ? entry.pending : undefined;
    if (fresh || !pending || Date.parse(pending.expiresAt) <= Date.now()) {
      try {
        pending = await api<CliAuthorizationResponse>(access, {
          method: 'POST',
          path: '/api/cli/authorizations',
          body: JSON.stringify({ name }),
        });
      } catch (error) {
        if (error instanceof Error && pending && Date.parse(pending.expiresAt) > Date.now())
          throw new CliError(
            `${error.message}\n旧验证码 ${pending.userCode} 仍可批准，运行 vibench login 会继续等待原申请。`,
          );
        throw error;
      }
      entries[url] = { pending };
      save(path, entries);
    }
    showAuthorization(pending, url);
    const result = await waitForApproval(url, pending, wait);
    if (result.status === 'approved') {
      entries[url] = { token: result.token };
      save(path, entries);
      process.stdout.write('登录成功。\n' + renderIdentity(url, result.client));
      return;
    }
    delete entries[url];
    save(path, entries);
    throw new CliError(result.status === 'denied' ? '登录申请已拒绝' : '登录申请已过期，请重新运行 vibench login');
  });
}

async function waitForApproval(url: string, pending: CliAuthorizationResponse, wait: number): Promise<CliPollResponse> {
  const expires = Date.parse(pending.expiresAt);
  const deadline = Math.min(Date.now() + wait * 1000, expires);
  const access = clientAccess(url);
  do {
    // Zero wait means one check with an ordinary request timeout and no polling interval.
    const remaining = wait === 0 ? REQUEST_TIMEOUT_MS : Math.max(1, deadline - Date.now());
    try {
      const result = await api<CliPollResponse>(access, {
        method: 'POST',
        path: '/api/cli/authorizations/token',
        body: JSON.stringify({ deviceCode: pending.deviceCode }),
        timeoutMs: Math.min(remaining, REQUEST_TIMEOUT_MS),
      });
      if (result.status !== 'pending') return result;
    } catch (error) {
      if (remaining <= REQUEST_TIMEOUT_MS && error instanceof RequestTimeout) break;
      throw error;
    }
    if (wait === 0) break;
    await Bun.sleep(Math.max(0, Math.min(pending.intervalSeconds * 1000, deadline - Date.now())));
  } while (Date.now() < deadline);
  if (Date.now() >= expires) return { status: 'expired' };
  throw new CliError('等待批准超时，再次运行 vibench login 会继续等待同一个申请', 4);
}
