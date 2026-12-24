// The programs of another platform, as they ship: what `pnpm build:<platform>` compiles in
// apps/dispatcher and apps/cli, copied into the run directory and, for a Mac, signed as a release without an identity
// is. The server of the run hands them out (VIBENCH_DEVICE_BINARIES_DIR), so a machine of that platform can be added
// to it.
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { DevicePlatform } from '../../../deploy/release/devices.ts';
import { signDevices } from '../../../deploy/release/sign.ts';
import { E2E_DIR, type Run, childEnv } from './run.ts';

export const LINUX_CHIPS = ['x64', 'arm64'] as const;
export type LinuxChip = (typeof LINUX_CHIPS)[number];

/** Where the programs of a run are: `<platform>/vibench-dispatcher` and `<platform>/vibench` below it. */
export function deviceBinariesDir(run: Pick<Run, 'root'>): string {
  return join(run.root, 'device-binaries');
}

/** What `up --linux` and `up --intel-mac` ask for. */
export function devicePlatforms({ linux, intelMac }: { linux?: LinuxChip; intelMac?: boolean }): DevicePlatform[] {
  return [...(linux ? [`linux-${linux}` as const] : []), ...(intelMac ? ['darwin-x64' as const] : [])];
}

/** Compiles both programs for each platform and returns deviceBinariesDir. */
export function buildDevicePrograms(run: Run, platforms: DevicePlatform[]): string {
  for (const platform of platforms) buildFor(run, platform);
  signDevices(deviceBinariesDir(run), platforms, undefined, null);
  return deviceBinariesDir(run);
}

function buildFor(run: Run, platform: DevicePlatform): void {
  const folder = join(deviceBinariesDir(run), platform);
  mkdirSync(folder, { recursive: true });
  for (const [app, file] of [
    ['dispatcher', 'vibench-dispatcher'],
    ['cli', 'vibench'],
  ] as const) {
    const cwd = resolve(E2E_DIR, '..', app);
    const build = spawnSync('pnpm', [`build:${platform}`], { cwd, env: childEnv({}), encoding: 'utf8' });
    writeFileSync(join(run.logDir, `${app}-${platform}-build.log`), `${build.stdout}${build.stderr}`);
    if (build.status !== 0)
      throw new Error(`pnpm build:${platform} in apps/${app} failed:\n${build.stdout}${build.stderr}`);
    copyFileSync(join(cwd, 'dist', platform, file), join(folder, file));
  }
}
