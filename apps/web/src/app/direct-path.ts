import type { HostRelayStatus } from '@vibench/http';
import type { ConnectionControl, DirectPermission } from '@/lib/tunnel/connection.ts';

// What the hosted page's direct connection needs from the browser and the host
// (kb/plans/2026-12-04-hosted-direct-connect/direct-connection.md「第一次的选择」): Chrome's permission to reach
// the local network, read once as the page starts and followed after, so that the connection reads
// it synchronously (lib/tunnel/connection.ts, 关键决策 8, 10); and the host's direct address, asked
// once logged in and each time the connection page opens (runtime.ts's askHost, which uses these).

/** The names Chrome has used for the permission, newest first. */
const PERMISSION_NAMES = ['local-network-access', 'local-network'];

/**
 * The permission as last read; `ready` once it was first read (the connection's start() waits for it);
 * `watch`: told each time it changes (a direct socket waiting on the sheet gets its 5 seconds from then).
 */
export interface PermissionWatch {
  state(): DirectPermission;
  ready: Promise<void>;
  watch(listener: () => void): void;
}

/**
 * Follows the local network permission. A browser that has none of these names (Safari, iPhone: the
 * query throws a TypeError) is `unknown`: a direct tunnel there has its 5 seconds to open.
 */
export function watchLocalNetwork(
  permissions: Pick<Permissions, 'query'> | undefined = globalThis.navigator?.permissions,
): PermissionWatch {
  let current: DirectPermission = 'unknown';
  const listeners = new Set<() => void>();
  const ready = (async () => {
    if (!permissions) return;
    for (const name of PERMISSION_NAMES) {
      let status: PermissionStatus;
      try {
        status = await permissions.query({ name } as unknown as PermissionDescriptor);
      } catch {
        continue;
      }
      current = status.state;
      status.addEventListener('change', () => {
        current = status.state;
        for (const listener of listeners) listener();
      });
      return;
    }
  })();
  return { state: () => current, ready, watch: (listener) => void listeners.add(listener) };
}

/** The latest ask, by connection: an answer to an earlier one arriving later is not used. */
const latest = new WeakMap<object, number>();

/**
 * Asks the host for its direct address and hands it to the connection, which probes it once if
 * nothing was decided yet. Failing to ask changes nothing: it is asked again next time. An answer is
 * used only for the pairing it was asked for, and only if no later ask was made meanwhile.
 */
export async function offerFromHost(
  connection: Pick<ConnectionControl, 'offer' | 'generation'> | undefined,
  read: () => Promise<Pick<HostRelayStatus, 'direct'>>,
): Promise<void> {
  if (!connection) return;
  const generation = connection.generation;
  const ask = (latest.get(connection) ?? 0) + 1;
  latest.set(connection, ask);
  let status: Pick<HostRelayStatus, 'direct'>;
  try {
    status = await read();
  } catch {
    return;
  }
  if (connection.generation !== generation || latest.get(connection) !== ask) return;
  connection.offer(status.direct?.url ?? null);
}
