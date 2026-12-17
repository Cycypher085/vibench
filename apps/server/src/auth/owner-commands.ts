import type { DeviceReadiness } from '@vibench/http';
import type { ListenerState } from '../http/device-entry.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/client.ts';
import type { DeviceService } from '../domain/devices.ts';
import type { LocalPairingCode, PairingService } from '../domain/pairing.ts';
import type { HostCommand } from '../relay/rpc.ts';
import type { PasskeyService } from './passkeys.ts';
import type { AuthService } from './service.ts';

/**
 * The owner-socket commands that belong to the Server's data: a pairing link and a new password.
 * The running Server runs them for the command line; with no Server running, the command line runs
 * them itself under the owner lock.
 */
export function runHostCommand(command: HostCommand, passkeys: PasskeyService, auth: AuthService): unknown {
  // Only the running Server stops a session, makes a code for its own dispatcher and reports on itself.
  if (command.command === 'stop_session' || command.command === 'pair_code' || command.command === 'server_status')
    throw new Error('management_unavailable');
  if (command.command === 'pair_link') return passkeys.createLink();
  try {
    return auth.setUserHash(command.username, command.passwordHash);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('there is already a user')) throw new Error('user_exists');
    throw error;
  }
}

/** What `vibench status` and `vibench setup` learn about the running Server (owner socket server_status). */
export interface ServerStatus {
  update?: import('@vibench/http').UpdateStatus;
  /** VIBENCH_VERSION; null in a checkout. */
  version: string | null;
  build: string;
  /** Rows of drizzle's migrations table: compared with a package's build.json before an upgrade. */
  migrations: number;
  devices: Array<{
    id: string;
    name: string;
    online: boolean;
    /** Connected from this Mac: the host's own dispatcher. */
    loopback: boolean;
    version: string;
    readiness: DeviceReadiness;
  }>;
  /** Where it listens; null for an entrance that is not configured. The devices' entrance may be failing (retrying). */
  listeners: Record<'server' | 'web' | 'devices', ListenerState | null>;
}

export interface RunningServer {
  config: Config;
  db: Db;
  pairing: PairingService;
  devices: DeviceService;
  isLoopback(deviceId: string): boolean;
  update?: import('@vibench/http').UpdateStatus;
  listeners: ServerStatus['listeners'];
}

/** The owner-socket commands only a running Server has (runHostCommand refuses them offline). */
export function runServerCommand(
  command: Extract<HostCommand, { command: 'pair_code' | 'server_status' }>,
  server: RunningServer,
): LocalPairingCode | ServerStatus {
  if (command.command === 'pair_code')
    return server.pairing.createLocalCode({ name: command.name, adoptDeviceId: command.adoptDeviceId });
  const migrations = server.db.$client.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get()?.n;
  return {
    version: server.config.version ?? null,
    build: server.config.buildId,
    migrations: Number(migrations),
    devices: server.devices.list().map((device) => ({
      id: device.id,
      name: device.name,
      online: device.online,
      loopback: server.isLoopback(device.id),
      version: device.version,
      readiness: device.readiness,
    })),
    update: server.update,
    listeners: server.listeners,
  };
}
