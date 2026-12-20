// `vibench uninstall [--purge-data --yes]` (spec 逻辑变动 uninstall): stops both services and removes their
// LaunchAgents, the programs (bin/, versions/, current, previous), config.toml and run/. What makes the
// host this host stays unless asked: the database, the relay identity, backups, the Dispatcher's state and
// identity (dispatcher.toml), worktrees, attachments, ssh, logs. config.toml holds the agent key the kept
// sessions' credentials derive from, so a copy goes to backups/ first: putting it back keeps them working
// after a reinstall. `--purge-data --yes` removes the whole home.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { AdminContext } from './context.ts';
import { confirmStop } from './io.ts';
import { stamp } from './upgrade.ts';

/** Kept by default: the host's data and identity. */
const KEPT = [
  'data',
  'relay',
  'backups',
  'dispatcher',
  'worktrees',
  'attachments',
  'ssh',
  'ssh-gate',
  'logs',
  'dispatcher.toml',
];
const REMOVED = ['bin', 'Vibench.app', 'versions', 'current', 'previous', 'config.toml', 'run'];

/** A folder that looks like a Vibench home, not something a wrong VIBENCH_HOME points at. */
function looksLikeHome(ctx: AdminContext): boolean {
  const { home, osHome } = ctx;
  if (home === '/' || home === osHome) return false;
  return ['versions', 'current', 'config.toml', 'dispatcher.toml', 'data'].some((name) => existsSync(join(home, name)));
}

export async function uninstall(ctx: AdminContext, options: { purgeData: boolean; yes: boolean }): Promise<void> {
  const { io, home, paths } = ctx;
  if (!existsSync(home)) throw new Error(`${home} 不存在，没有可以卸载的`);
  if (!looksLikeHome(ctx))
    throw new Error(`${home} 不像 Vibench 的目录（没有 versions、current、config.toml），不动它`);
  if (options.purgeData && !options.yes)
    throw new Error('--purge-data 会删掉整个目录（库、主机身份、worktree），要同时加 --yes');
  await confirmStop(io, 'vibench uninstall', options.yes);
  await ctx.services.disable('dispatcher');
  await ctx.services.disable('server');
  if (options.purgeData) {
    rmSync(home, { recursive: true, force: true });
    io.out(
      `已删除 ${home}。主机身份也没了：手机和子设备要重新配对，旧准入码不能复用。如需重新加入中转，请联系维护者撤销旧资格、补发准入码。\n`,
    );
  } else {
    let saved: string | undefined;
    if (existsSync(paths.config)) {
      saved = join(paths.backups, `uninstall-${stamp()}`);
      mkdirSync(saved, { recursive: true, mode: 0o700 });
      copyFileSync(paths.config, join(saved, 'config.toml'));
    }
    for (const name of REMOVED) rmSync(join(home, name), { recursive: true, force: true });
    const kept = readdirSync(home).filter((name) => KEPT.includes(name));
    io.out(
      `已卸载：后台服务、程序（bin/、Vibench.app、versions/）和 config.toml。\n` +
        `保留了 ${home} 里的 ${kept.join('、') || '（没有）'}：库、主机身份和 worktree 都在，重装后照常使用。\n` +
        (saved
          ? `config.toml 的副本在 ${join(saved, 'config.toml')}（含密钥）：重装后先把它放回 ${paths.config}，再运行 vibench setup，进行中的会话凭据才对得上。\n`
          : '') +
        `以后要连数据一起删，直接删掉 ${home}（主机身份也会没了）。\n`,
    );
  }
  io.out(
    '要清除这台 Mac 上 Vibench.app 的隐私授权记录，请自行运行 tccutil reset All dev.vibench.host。\n' +
      'install.sh 往 ~/.zprofile（和 ~/.bash_profile）加的那行 export PATH="$HOME/.vibench/bin:$PATH" 没有删，不要了就手动删掉。\n',
  );
}
