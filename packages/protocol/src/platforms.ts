/**
 * What a device program (the dispatcher and the agents' command line) is built for: the system and the chip, as
 * `process.platform` and `process.arch` name them. darwin-arm64 is the host's own, every other is of a device only
 * (darwin-x64: a Mac with an Intel chip). The Server's download routes, the dispatcher, the command line and the
 * release take the list from here. Linux means glibc.
 */
export const DEVICE_PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64'] as const;

export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/** The platform of a machine that reports `os` and `arch`; undefined when no program is built for it. */
export function devicePlatform(os: string, arch: string): DevicePlatform | undefined {
  return DEVICE_PLATFORMS.find((platform) => platform === `${os}-${arch}`);
}
