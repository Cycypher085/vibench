import { HostRelay, type HostRelayHooks } from './host.ts';
import { callManagement, type ManagementCommand, type RelayCommand } from './rpc.ts';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { PROTOCOL_VERSION } from '@vibench/protocol';
import type { RelayStatus } from './state.ts';

/**
 * CLI boundary: only a missing/refused socket permits trying the exclusive offline owner lock. Offline,
 * `hooks` stand in for the Server's: what a leave or join ends besides the registration.
 */
export async function relayCommand(
  dir: string,
  command: RelayCommand,
  hooks: HostRelayHooks = {},
  timeoutMs = 10000,
): Promise<RelayStatus> {
  const offline = (host: HostRelay) => {
    host.setHooks(hooks);
    return host.command(command);
  };
  return (await ownerCommand(dir, command, offline, timeoutMs)) as RelayStatus;
}

/**
 * Runs a command on the running Server's owner socket. Only when no Server answers there (no socket,
 * or refused) does it take the exclusive owner lock and run `offline` in this process; a busy lock
 * then fails with state_busy, so nothing is ever done beside a running owner.
 */
export async function ownerCommand<T>(
  dir: string,
  command: ManagementCommand,
  offline: (host: HostRelay) => Promise<T>,
  timeoutMs = 10000,
): Promise<T> {
  try {
    return (await callManagement(dir, command, timeoutMs)) as T;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (!['ENOENT', 'ECONNREFUSED'].includes(code)) {
      if (command.command === 'join' && (code || (error as Error).message === 'management_unavailable'))
        throw new Error('join_unknown');
      throw error;
    }
  }
  const host = new HostRelay(dir, {
    apiVersion: API_VERSION,
    tunnelVersion: TUNNEL_VERSION,
    dispatcherProtocolVersion: PROTOCOL_VERSION,
    build: 'cli',
  });
  try {
    host.openOffline();
    return await offline(host);
  } finally {
    await host.close();
  }
}
