import { type ChildProcess, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isRelayMachine, RELAY_MACHINE_HEADER } from '@vibench/connection/relay';

type Run = (
  file: string,
  args: readonly string[],
  options: { encoding: 'utf8' },
  done: (error: Error | null, stdout: string) => void,
) => Pick<ChildProcess, 'kill' | 'unref'>;

/** The IOPlatformUUID in what `ioreg` printed. */
export function parseHardwareUuid(output: string): string | undefined {
  return /"IOPlatformUUID"\s*=\s*"([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})"/i.exec(output)?.[1];
}

/**
 * Not spawnSync: in Bun 1.4.2 it can miss the child's end and spin forever, its own timeout included
 * (kb/plans/2026-12-22-spawnsync-hang.md). For the same reason the limit is a timer here and does not
 * wait for the child to report anything.
 */
export function readHardwareUuid({
  run = execFile,
  timeoutMs = 500,
}: {
  run?: Run;
  timeoutMs?: number;
} = {}): Promise<string | undefined> {
  if (process.platform !== 'darwin') return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const child = run(
      '/usr/sbin/ioreg',
      ['-rd1', '-c', 'IOPlatformExpertDevice'],
      { encoding: 'utf8' },
      (error, stdout) => {
        clearTimeout(timer);
        resolve(error ? undefined : parseHardwareUuid(stdout));
      },
    );
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      child.unref();
      resolve(undefined);
    }, timeoutMs);
  });
}

/** What HostRelay reads through; the tests replace `read` (test/support/fake-hardware.ts). */
export const hardware = { read: (): Promise<string | undefined> => readHardwareUuid() };

export function fingerprint(url: string, uuid: string): string {
  return createHash('sha256')
    .update('vibench-relay:machine:v1\0' + new URL(url).hostname + '\0' + uuid)
    .digest('base64url');
}

export function machineHeaders(machine?: string) {
  return isRelayMachine(machine) ? { [RELAY_MACHINE_HEADER]: machine } : undefined;
}
