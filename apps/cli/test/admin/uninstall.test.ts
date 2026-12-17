// `vibench uninstall` (spec C4): by default it removes the services and the programs and keeps the data and
// the host's identity (a copy of config.toml, with the agent key, goes to backups/); --purge-data --yes removes
// the home. It asks before ending the sessions and refuses a folder that is not a Vibench home. The
// LaunchAgents go through the real launchdServices and a fake launchctl.
import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABELS, plistPath } from '../../src/admin/launchd.ts';
import { launchdServices } from '../../src/admin/services.ts';
import { uninstall } from '../../src/admin/uninstall.ts';
import { testContext } from './support/context.ts';
import { installedHost } from './support/host.ts';
import { tempDir } from '../support/run.ts';

const work = tempDir('vb-uninstall-');
afterAll(() => work.remove());
let count = 0;
const root = () => join(work.path, String(++count));

/** An installed host whose services are LaunchAgents of a fake launchctl, both started. */
async function launchdHost(answers: string[] = [], interactive = true) {
  const host = await installedHost(root(), { running: false, answers, interactive });
  const { ctx } = host;
  ctx.services = launchdServices({
    home: ctx.home,
    osHome: ctx.osHome,
    launchctl: ctx.launchctl,
    path: '/usr/bin:/bin',
  });
  await ctx.services.start('server');
  await ctx.services.start('dispatcher');
  const log = () => readFileSync(join(host.launchctlDir, 'launchctl.log'), 'utf8');
  return { ...host, log };
}

describe.concurrent('vibench uninstall', () => {
  test('keeps the data and the identity, removes the services and the programs', async () => {
    const host = await launchdHost();
    const { ctx } = host;
    mkdirSync(ctx.paths.worktrees, { recursive: true });
    const config = readFileSync(ctx.paths.config, 'utf8');
    await uninstall(ctx, { purgeData: false, yes: true });
    for (const service of ['server', 'dispatcher'] as const) {
      expect(existsSync(plistPath(ctx.osHome, LABELS[service]))).toBe(false);
      expect(ctx.services.loaded(service)).toBe(false);
    }
    // The Dispatcher stops first.
    const log = host.log();
    expect(log.indexOf('bootout gui/501/com.vibench.dispatcher')).toBeLessThan(
      log.indexOf('bootout gui/501/com.vibench.server'),
    );
    expect(log).toContain('disable gui/501/com.vibench.server');
    expect(readdirSync(ctx.home).sort()).toEqual(['backups', 'data', 'dispatcher.toml', 'logs', 'worktrees']);
    const [saved] = readdirSync(ctx.paths.backups).filter((name) => name.startsWith('uninstall-'));
    expect(readFileSync(join(ctx.paths.backups, saved!, 'config.toml'), 'utf8')).toBe(config);
    expect(host.io.stdout).toContain('保留了');
    expect(host.io.stdout).toContain('export PATH="$HOME/.vibench/bin:$PATH" 没有删');
  }, 30_000);

  test('--purge-data --yes removes the home and says the identity is gone', async () => {
    const host = await launchdHost();
    await uninstall(host.ctx, { purgeData: true, yes: true });
    expect(existsSync(host.ctx.home)).toBe(false);
    expect(host.io.stdout).toContain('主机身份也没了');
  }, 30_000);

  test('asks first; refuses --purge-data without --yes, and a folder that is not a Vibench home', async () => {
    const no = await launchdHost(['n']);
    await expect(uninstall(no.ctx, { purgeData: false, yes: false })).rejects.toThrow('没有确认，什么都没有改');
    expect(no.ctx.services.loaded('dispatcher')).toBe(true);
    expect(existsSync(no.ctx.paths.current)).toBe(true);
    const script = await launchdHost([], false);
    await expect(uninstall(script.ctx, { purgeData: false, yes: false })).rejects.toThrow('要继续就加 --yes');
    await expect(uninstall(script.ctx, { purgeData: true, yes: false })).rejects.toThrow('--purge-data 会删掉整个目录');
    expect(existsSync(script.ctx.paths.current)).toBe(true);
    const elsewhere = join(root(), 'documents');
    mkdirSync(join(elsewhere, 'notes'), { recursive: true });
    const { ctx } = testContext(elsewhere);
    await expect(uninstall(ctx, { purgeData: true, yes: true })).rejects.toThrow('不像 Vibench 的目录');
    expect(existsSync(join(elsewhere, 'notes'))).toBe(true);
  }, 30_000);
});
