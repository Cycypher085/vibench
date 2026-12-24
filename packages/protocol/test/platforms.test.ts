import { describe, expect, it } from '@vibench/test-kit';
import { DEVICE_PLATFORMS, devicePlatform } from '../src/index.ts';

describe('device platforms', () => {
  it('are the ones a device program is built for', () => {
    expect(DEVICE_PLATFORMS).toEqual(['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64']);
  });

  it('are named by what process.platform and process.arch say', () => {
    expect(devicePlatform('darwin', 'arm64')).toBe('darwin-arm64');
    expect(devicePlatform('darwin', 'x64')).toBe('darwin-x64');
    expect(devicePlatform('linux', 'x64')).toBe('linux-x64');
    expect(devicePlatform('linux', 'arm64')).toBe('linux-arm64');
  });

  it.each([
    ['darwin', 'ia32'],
    ['linux', 'ia32'],
    ['linux', 'riscv64'],
    ['win32', 'x64'],
    ['Linux', 'x86_64'],
    ['', ''],
    ['linux-x64', ''],
  ])('%s %s has no program', (os, arch) => {
    expect(devicePlatform(os, arch)).toBeUndefined();
  });
});
