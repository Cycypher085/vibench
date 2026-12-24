import { existsSync } from 'node:fs';
import type { PasskeyLink } from '@vibench/http';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { renderUnicodeCompact } from 'uqr';
import { ChallengeStore } from '../auth/challenges.ts';
import { runHostCommand } from '../auth/owner-commands.ts';
import { PasskeyService } from '../auth/passkeys.ts';
import { hashPassword } from '../auth/password.ts';
import { AuthService, deletePasskeyLogins, type UserView } from '../auth/service.ts';
import { loadConfig } from '../config.ts';
import { openDatabase, openDatabaseReadOnly } from '../db/client.ts';
import { stderrLogger } from '../logger.ts';
import type { HostRelay } from '../relay/host.ts';
import { ownerCommand } from '../relay/management.ts';
import type { HostCommand } from '../relay/rpc.ts';
import { relayStateDir } from '../relay/state.ts';

type Env = Record<string, string | undefined>;

/**
 * A command the running Server must carry out (it alone may write links and close streams), or,
 * with no Server answering on the owner socket, this process under the owner lock with its own
 * configuration and database.
 */
function hostCommand(env: Env, command: HostCommand): Promise<unknown> {
  return ownerCommand(relayStateDir(env), command, async (host: HostRelay) => {
    if (command.command === 'pair_link') host.readPublicKey();
    let config;
    try {
      config = loadConfig(env);
    } catch {
      throw new Error('configuration_error');
    }
    const now = () => new Date();
    if (command.command === 'get_user') {
      // Reading neither makes a database nor migrates one: a Mac before its setup has none, so no user either.
      if (!existsSync(config.dbPath)) return { username: null };
      const client = openDatabaseReadOnly(config.dbPath);
      try {
        return { username: new AuthService(drizzle({ client }), config, now).username() };
      } finally {
        client.close();
      }
    }
    const db = openDatabase(config.dbPath);
    try {
      const auth = new AuthService(db, config, now);
      const passkeys = new PasskeyService(db, config, now, auth, new ChallengeStore(now), () => host.pairingState());
      return runHostCommand(command, passkeys, auth);
    } finally {
      db.$client.close();
    }
  });
}

/**
 * After a leave or join done offline, every passkey login is of the old identity. With the database
 * named they end now; without it, or if it cannot be opened, the Server ends them when it next starts.
 */
export function endPasskeyLoginsOffline(env: Env): void {
  const later = 'Server 下次启动时结束旧主机身份的通行密钥登录';
  if (!env.VIBENCH_DB_PATH) {
    console.error(`没有 VIBENCH_DB_PATH：${later}`);
    return;
  }
  try {
    // The CLI parses all of stdout as one JSON status, even on the first migration.
    const db = openDatabase(env.VIBENCH_DB_PATH, { logger: stderrLogger });
    try {
      const ended = deletePasskeyLogins(db, null);
      console.error(`已结束 ${ended.length} 个通行密钥登录`);
    } finally {
      db.$client.close();
    }
  } catch (error) {
    console.error(`没能打开数据库（${(error as Error).message}）：${later}`);
  }
}

export async function pairLink(env: Env): Promise<PasskeyLink> {
  return (await hostCommand(env, { command: 'pair_link' })) as PasskeyLink;
}

/** The link is what this command hands over; it goes to standard output only, never to a log. */
export function printPairLink(link: PasskeyLink): void {
  console.log(link.url);
  console.log(`Expires: ${new Date(link.expiresAt).toLocaleString()} (15 minutes, one use)`);
  console.log(renderUnicodeCompact(link.url));
  console.log('Previous unused pairing links have been revoked.');
}

/** The name of this host's one user; null before it is set up. */
export async function getUser(env: Env): Promise<{ username: string | null }> {
  return (await hostCommand(env, { command: 'get_user' })) as { username: string | null };
}

/**
 * The hash is made here; the Server changes the password (and with `rename` the existing user's name) and ends
 * every login in one transaction.
 */
export async function setUser(
  env: Env,
  username: string,
  password: string,
  options: { rename?: boolean } = {},
): Promise<UserView> {
  const passwordHash = await hashPassword(password);
  return (await hostCommand(env, { command: 'set_user', username, passwordHash, ...options })) as UserView;
}
