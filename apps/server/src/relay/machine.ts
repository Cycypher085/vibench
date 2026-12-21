import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isRelayMachine, RELAY_MACHINE_HEADER } from '@vibench/connection/relay';

export const hardware = {
  read(): string | undefined {
    if (process.platform !== 'darwin') return;
    const result = spawnSync('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
      encoding: 'utf8',
      timeout: 500,
    });
    if (result.status !== 0) return;
    return /"IOPlatformUUID"\s*=\s*"([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})"/i.exec(result.stdout)?.[1];
  },
};

export function fingerprint(url: string, uuid: string): string {
  return createHash('sha256')
    .update('vibench-relay:machine:v1\0' + new URL(url).hostname + '\0' + uuid)
    .digest('base64url');
}

export function machineHeaders(machine?: string) {
  return isRelayMachine(machine) ? { [RELAY_MACHINE_HEADER]: machine } : undefined;
}
