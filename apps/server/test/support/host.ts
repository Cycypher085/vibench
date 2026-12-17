import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect } from '@vibench/test-kit';
import type { Registration } from '../../src/relay/state.ts';

export const HOST_ID = 'rh_' + 'h'.repeat(43);
export const OTHER_HOST_ID = 'rh_' + 'o'.repeat(43);
/** Nothing listens there: the control connection keeps retrying, as when the relay is out of reach. */
export const UNREACHABLE_RELAY = 'ws://127.0.0.1:1/ws';
export const SERVER_DIR = join(import.meta.dirname, '../..');

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** An empty 0700 directory for a host's relay state, removed after the test. */
export function stateDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-host-'));
  chmodSync(dir, 0o700);
  dirs.push(dir);
  return dir;
}

/** A relay state directory of a host that has joined (and may since have been switched off or revoked). */
export function joinedHost(registration: Partial<Registration> = {}, dir = stateDir()): string {
  writeRegistration(dir, registration);
  return dir;
}

export function writeRegistration(dir: string, registration: Partial<Registration> = {}): void {
  const value: Registration = {
    schema: 1,
    relayUrl: UNREACHABLE_RELAY,
    hostId: HOST_ID,
    credential: 'rc_' + 'c'.repeat(43),
    enabled: true,
    membership: 'joined',
    generation: 1,
    ...registration,
  };
  writeFileSync(join(dir, 'registration.json'), JSON.stringify(value), { mode: 0o600 });
}

/** The host's Noise public key, as the Server generated it when it started online. */
export function hostPublicKey(dir: string): string {
  return JSON.parse(readFileSync(join(dir, 'noise-key.json'), 'utf8')).publicKey;
}

/** The JSON inside a pairing link, checked to be canonical base64url after `#offer=`. */
export function offerOf(url: string): Record<string, unknown> {
  const fragment = new URL(url).hash;
  expect(fragment.startsWith('#offer=')).toBe(true);
  const encoded = fragment.slice('#offer='.length);
  const bytes = Buffer.from(encoded, 'base64url');
  expect(bytes.toString('base64url')).toBe(encoded);
  return JSON.parse(bytes.toString('utf8'));
}

export function tokenOf(url: string): string {
  return offerOf(url).token as string;
}

/** Node's compile cache for the command lines: about 0.1 s off each start (they load most of the Server). */
const COMPILE_CACHE = join(tmpdir(), 'vibench-server-test-compile-cache');

/**
 * Runs a command line of the Server as its own process. Asynchronous on purpose: the Server under
 * test runs in this process and has to answer on its owner socket meanwhile.
 */
export function runCli(
  script: string,
  args: string[],
  env: Record<string, string>,
  input?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      [join('src/cli', script), ...args],
      {
        cwd: SERVER_DIR,
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', NODE_COMPILE_CACHE: COMPILE_CACHE, ...env },
        encoding: 'utf8',
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? Number((error as { code?: number }).code ?? 1) : 0, stdout, stderr }),
    );
    child.stdin?.end(input ?? '');
  });
}
