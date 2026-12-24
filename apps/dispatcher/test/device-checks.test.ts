import { expect, test } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deviceCheck } from '../src/commands/checks.ts';

test('empty PATH reports every missing tool and identity, and unreachable proxy; checks write nothing', async () => {
  const home = mkdtempSync(join(tmpdir(), 'vibench-check-'));
  try {
    const result = await deviceCheck({ masters: [] }, { home, vibenchHome: join(home, 'vh'), path: home, claudeProxy: 'http://127.0.0.1:1' });
    for (const id of ['git', 'git_identity', 'rsync', 'mise', 'uv'])
      expect(result.items.find((i) => i.id === id)?.status).toBe('missing');
    expect(result.items.find((i) => i.id === 'claude_proxy')?.status).toBe('fail');
    expect(result.items.some((i) => i.id === 'remote_login')).toBe(true);
    expect(await Array.fromAsync(new Bun.Glob('**/*').scan(home))).toEqual([]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('fake executables distinguish broken tools and missing identity; none proxy is not applicable', async () => {
  const home = mkdtempSync(join(tmpdir(), 'vibench-check-'));
  const bin = join(home, 'bin');
  mkdirSync(bin);
  try {
    for (const tool of ['git', 'rsync', 'mise', 'uv'])
      writeFileSync(join(bin, tool), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
    let result = await deviceCheck({ masters: [] }, { home, vibenchHome: join(home, 'vh'), path: bin, claudeProxy: 'none' });
    for (const id of ['git', 'git_identity', 'rsync', 'mise', 'uv'])
      expect(result.items.find((i) => i.id === id)?.status).toBe('fail');
    expect(result.items.find((i) => i.id === 'claude_proxy')?.status).toBe('na');
    for (const tool of ['git', 'rsync', 'mise', 'uv'])
      writeFileSync(join(bin, tool), '#!/bin/sh\necho fixture\n', { mode: 0o700 });
    result = await deviceCheck({ masters: [] }, { home, vibenchHome: join(home, 'vh'), path: bin, claudeProxy: 'none' });
    for (const id of ['git', 'git_identity', 'rsync', 'mise', 'uv'])
      expect(result.items.find((i) => i.id === id)?.status).toBe('pass');
    writeFileSync(join(bin, 'git'), '#!/bin/sh\n[ "$1" = "--version" ] && echo git\nexit 0\n', { mode: 0o700 });
    result = await deviceCheck({ masters: [] }, { home, vibenchHome: join(home, 'vh'), path: bin, claudeProxy: 'none' });
    expect(result.items.find((i) => i.id === 'git_identity')?.status).toBe('missing');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('remote login is asked on the ports sshd is configured for on Linux, on 22 on a Mac', async () => {
  const home = mkdtempSync(join(tmpdir(), 'vibench-check-'));
  const listening = createServer().listen(0, '127.0.0.1');
  try {
    await once(listening, 'listening');
    const { port } = listening.address() as AddressInfo;
    const remoteLogin = async (platform: NodeJS.Platform) => {
      const environment = { home, vibenchHome: join(home, 'vh'), path: home, claudeProxy: 'none', platform, sshdDirectory: home };
      return (await deviceCheck({ masters: [] }, environment)).items.find((item) => item.id === 'remote_login')!;
    };
    mkdirSync(join(home, 'sshd_config.d'));
    writeFileSync(join(home, 'sshd_config'), 'Include sshd_config.d/*.conf\n#Port 22\n  port 1\nPermitRootLogin no\n');
    expect((await remoteLogin('linux')).status).toBe('fail');
    // Files only root may read are passed over.
    writeFileSync(join(home, 'sshd_config.d', '50-cloud.conf'), 'Port 2\n', { mode: 0o000 });
    writeFileSync(join(home, 'sshd_config.d', '60-port.conf'), `Port=${port}\n`);
    expect(await remoteLogin('linux')).toEqual({ id: 'remote_login', status: 'pass', detail: `127.0.0.1:${port} connected` });
    expect((await remoteLogin('darwin')).detail).not.toContain(String(port));
    // Without a port written down it is 22.
    for (const file of ['sshd_config', 'sshd_config.d/60-port.conf']) writeFileSync(join(home, file), '');
    expect((await remoteLogin('linux')).detail).toContain(':22');
  } finally {
    listening.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test('master probes use <Vibench home>/ssh/config, wherever the Vibench home is', async () => {
  const home = mkdtempSync(join(tmpdir(), 'vibench-check-'));
  const vibenchHome = join(home, 'vh');
  const bin = join(home, 'bin');
  const calls = join(home, 'calls');
  mkdirSync(bin);
  try {
    for (const tool of ['ssh', 'git'])
      writeFileSync(join(bin, tool), `#!/bin/sh\nprintf '${tool} %s\\n' "$*" >> '${calls}'\necho ok\n`, { mode: 0o700 });
    const config = join(vibenchHome, 'ssh', 'config');
    await deviceCheck({ masters: [{ deviceId: 'main', repos: ['/repo'] }] }, { home, vibenchHome, path: bin, claudeProxy: 'none' });
    const seen = readFileSync(calls, 'utf8');
    expect(seen).toContain(`ssh -F ${config} vibench-main vibench-gate ping\n`);
    expect(seen).toContain(`git -c core.sshCommand=/usr/bin/ssh -F '${config}' ls-remote vibench-main:/repo HEAD\n`);
    expect(seen).not.toContain('.vibench/');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('device check tools cannot put Dispatcher environment variables into their reports', async () => {
  const home = mkdtempSync(join(tmpdir(), 'vibench-check-'));
  const previous = process.env.VIBENCH_LOCAL_DISPATCHER_PROOF;
  process.env.VIBENCH_LOCAL_DISPATCHER_PROOF = 'synthetic-obsolete-proof';
  try {
    writeFileSync(join(home, 'git'), '#!/bin/sh\nprintf "%s\\n" "${VIBENCH_LOCAL_DISPATCHER_PROOF:-clean}"\n', {
      mode: 0o700,
    });
    const report = await deviceCheck({ masters: [] }, { home, vibenchHome: home, path: home, claudeProxy: 'none' });
    expect(report.items.find(({ id }) => id === 'git')).toMatchObject({ status: 'pass', detail: 'clean' });
  } finally {
    if (previous === undefined) delete process.env.VIBENCH_LOCAL_DISPATCHER_PROOF;
    else process.env.VIBENCH_LOCAL_DISPATCHER_PROOF = previous;
    rmSync(home, { recursive: true, force: true });
  }
});
