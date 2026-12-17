import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

export const DEFAULT_RELAY_URL = 'wss://relay.vibench.dev/ws';
export const relayUrlSchema = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    const u = new URL(value);
    return (
      (u.protocol === 'wss:' || (u.protocol === 'ws:' && ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname))) &&
      u.pathname === '/ws' &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    );
  });
const registrationSchema = z.strictObject({
  schema: z.literal(1),
  relayUrl: relayUrlSchema,
  hostId: z.string().regex(/^rh_[A-Za-z0-9_-]{43}$/),
  credential: z.string().regex(/^rc_[A-Za-z0-9_-]{43}$/),
  enabled: z.boolean(),
  membership: z.enum(['joined', 'revoked']),
  generation: z.number().int().nonnegative(),
  lastError: z
    .enum(['host_revoked', 'host_unauthorized', 'host_replaced', 'invalid_message', 'unsupported_relay_protocol'])
    .nullable()
    .optional(),
});
const dnsLabel = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const tailscaleHost = new RegExp('^(?:' + dnsLabel + '[.])+ts[.]net$');

/** Compare the original spelling too: URL alone hides default ports, dot segments and empty delimiters. */
export function validDirectUrl(url: string, hostId: string, loopbackPort?: number | 'any'): boolean {
  if (!URL.canParse(url) || url.length > 2048) return false;
  const parsed = new URL(url);
  const path = '/vibench/' + hostId.slice(3, 11);
  if (tailscaleHost.test(parsed.hostname) && parsed.hostname.length <= 253)
    return url === 'wss://' + parsed.hostname + path;
  const port = Number(parsed.port || 80);
  return (loopbackPort === 'any' || loopbackPort === port) && port > 0 &&
    url === 'ws://127.0.0.1:' + port + path;
}

const directSchema = z.strictObject({ schema: z.literal(1), url: z.string().max(2048), enabledAt: z.iso.datetime() });
export type DirectRecord = z.infer<typeof directSchema>;
export function readDirect(dir: string): DirectRecord | null {
  const file = join(dir, 'direct.json');
  return existsSync(file) ? directSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : null;
}
export function clearDirect(dir: string): void {
  rmSync(join(dir, 'direct.json'), { force: true });
}

export type Registration = z.infer<typeof registrationSchema>;
export interface RelayStatus {
  relayUrl: string | null;
  hostId: string | null;
  membership: 'unjoined' | 'joined' | 'revoked';
  enabled: boolean;
  connection: 'stopped' | 'connecting' | 'connected' | 'error';
  devices: number;
  lastError: string | null;
  observedAt: string;
  stale: boolean;
}
export function relayStateDir(env: { VIBENCH_RELAY_STATE_DIR?: string; VIBENCH_DB_PATH?: string }): string {
  return resolve(env.VIBENCH_RELAY_STATE_DIR || join(dirname(env.VIBENCH_DB_PATH || './data/vibench.sqlite'), 'relay'));
}
export function readRegistration(dir: string): Registration | null {
  const file = join(dir, 'registration.json');
  return existsSync(file) ? registrationSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : null;
}
export function writeAtomic(dir: string, name: string, value: unknown): void {
  const temp = join(dir, `.${name}.${randomUUID()}`);
  try {
    const fd = openSync(temp, 'wx', 0o600);
    try {
      writeFileSync(fd, JSON.stringify(value) + '\n');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, join(dir, name));
    const directory = openSync(dir, 'r');
    try {
      fsyncSync(directory);
    } finally {
      closeSync(directory);
    }
  } finally {
    rmSync(temp, { force: true });
  }
}
export function preflight(dir: string): void {
  writeAtomic(dir, 'write-probe', {});
  unlinkSync(join(dir, 'write-probe'));
}
export function saveRegistration(dir: string, value: Registration | null): void {
  if (value) writeAtomic(dir, 'registration.json', registrationSchema.parse(value));
  else if (existsSync(join(dir, 'registration.json'))) {
    unlinkSync(join(dir, 'registration.json'));
    const fd = openSync(dir, 'r');
    fsyncSync(fd);
    closeSync(fd);
  }
}
/** Startup/CLI boundary. OS-backed lock survives stale socket files, but not a dead process. */
export function acquireOwner(dir: string): DatabaseSync {
  let lock: DatabaseSync | undefined;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    lock = new DatabaseSync(join(dir, 'owner.sqlite'));
    chmodSync(join(dir, 'owner.sqlite'), 0o600);
    lock.exec('PRAGMA busy_timeout=0; BEGIN EXCLUSIVE');
    return lock;
  } catch {
    lock?.close();
    throw new Error('state_busy');
  }
}
export function statusOf(registration: Registration | null, stale: boolean, error: string | null = null): RelayStatus {
  return {
    relayUrl: registration?.relayUrl ?? null,
    hostId: registration?.hostId ?? null,
    membership: registration?.membership ?? 'unjoined',
    enabled: registration?.enabled ?? false,
    connection: error ? 'error' : 'stopped',
    devices: 0,
    lastError: error ?? registration?.lastError ?? null,
    observedAt: new Date().toISOString(),
    stale,
  };
}
