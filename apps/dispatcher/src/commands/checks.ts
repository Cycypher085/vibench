import { vibenchPaths } from '@vibench/home';
import { agentEnvironment } from '../agents/environment.ts';
import { shellQuote } from './access.ts';
import { readdir, readFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { join } from 'node:path';
import type { CommandPayload, DeviceCheckItem } from '@vibench/protocol';

export interface CheckEnvironment {
  /** HOME of the tool probes (git's global identity); defaults to the process's. */
  home?: string;
  /** The SSH config of master probes is <vibenchHome>/ssh/config, what access.configure writes. */
  vibenchHome: string;
  path?: string;
  claudeProxy: string;
  /** Only tests set these two. */
  platform?: NodeJS.Platform;
  sshdDirectory?: string;
}

/** Read-only command boundary. Every subprocess and TCP probe has a deadline. */
export async function deviceCheck(payload: CommandPayload<'device.check'>, config: CheckEnvironment) {
  const env = { ...agentEnvironment(), HOME: config.home ?? process.env.HOME, PATH: config.path ?? process.env.PATH };
  // One broken tool must not discard the other observations in this command.
  const probe = (tool: string, args: string[], allowEmpty = false) =>
    executable(tool, args, env, allowEmpty).catch(
      (error): DeviceCheckItem => ({ id: tool, status: 'fail', detail: String(error) }),
    );
  const items = await Promise.all(['git', 'rsync', 'mise', 'uv'].map((tool) => probe(tool, ['--version'])));
  const git = items.find((item) => item.id === 'git')!;
  const identity =
    git.status === 'pass'
      ? await Promise.all(['user.name', 'user.email'].map((key) => probe('git', ['config', '--global', key])))
      : [git];
  items.splice(1, 0, {
    id: 'git_identity',
    status: git.status !== 'pass' ? git.status : identity.every((i) => i.status === 'pass') ? 'pass' : 'missing',
    detail: identity.every((i) => i.status === 'pass')
      ? 'user.name and user.email configured'
      : 'Configure global user.name and user.email',
  });
  const proxy = config.claudeProxy;
  if (proxy === 'none') items.push({ id: 'claude_proxy', status: 'na', detail: '不走代理' });
  else {
    const url = new URL(proxy);
    items.push(
      await tcpCheck(
        'claude_proxy',
        url.hostname.replace(/^\[|\]$/g, ''),
        Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
      ),
    );
  }
  const ports = (config.platform ?? process.platform) === 'darwin' ? [22] : await sshdPorts(config.sshdDirectory);
  const logins = await Promise.all(ports.map((port) => tcpCheck('remote_login', '127.0.0.1', port)));
  items.push(logins.find((login) => login.status === 'pass') ?? logins[0]!);
  const sshConfig=vibenchPaths(config.vibenchHome).sshConfig;
  for (const master of payload.masters) {
    const alias='vibench-'+master.deviceId;
    if (!/^[A-Za-z0-9_-]+$/.test(master.deviceId)) throw new Error('Invalid master id');
    const ssh=await probe('ssh',['-F',sshConfig,alias,'vibench-gate ping']);
    items.push({...ssh,id:'master:'+master.deviceId+':ssh'});
    for (const repo of master.repos) {
      const result=await probe('git',['-c','core.sshCommand=/usr/bin/ssh -F '+shellQuote(sshConfig),'ls-remote',alias+':'+repo,'HEAD'],true);
      items.push({...result,id:'master:'+master.deviceId+':repo:'+repo});
    }
  }
  return { items };
}

async function executable(tool: string, args: string[], env: NodeJS.ProcessEnv, allowEmpty = false): Promise<DeviceCheckItem> {
  const path = Bun.which(tool, { PATH: env.PATH });
  if (!path) return { id: tool, status: 'missing', detail: `${tool} not found in PATH` };
  const proc = Bun.spawn([path, ...args], { env, cwd: env.HOME, stdout: 'pipe', stderr: 'pipe', timeout: 3000 });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return {
    id: tool,
    status: code !== 0 ? 'fail' : stdout.trim() || allowEmpty ? 'pass' : 'missing',
    detail: (code === 0 ? stdout : stderr).trim().slice(0, 1000) || `exit ${code}`,
  };
}

/** The ports sshd is configured for: servers often move it from 22. What only root may read is passed over. */
async function sshdPorts(directory = '/etc/ssh'): Promise<number[]> {
  const more = await readdir(join(directory, 'sshd_config.d')).catch((): string[] => []);
  const files = ['sshd_config', ...more.filter((name) => name.endsWith('.conf')).map((name) => join('sshd_config.d', name))];
  const texts = await Promise.all(files.map((name) => readFile(join(directory, name), 'utf8').catch(() => '')));
  const ports = [...texts.join('\n').matchAll(/^[ \t]*port[ \t=]+(\d+)/gim)].map((match) => Number(match[1]));
  return ports.length ? ports : [22];
}

function tcpCheck(id: string, host: string, port: number): Promise<DeviceCheckItem> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const finish = (status: DeviceCheckItem['status'], detail: string) => {
      socket.destroy();
      resolve({ id, status, detail });
    };
    socket.setTimeout(3000);
    socket.once('connect', () => finish('pass', `${host}:${port} connected`));
    socket.once('error', (error) => finish('fail', error.message));
    socket.once('timeout', () => finish('fail', `${host}:${port} timed out after 3s`));
  });
}
