// The commands that install, manage or run the host, refused on a machine that can only be a device: the
// host runs on Apple silicon Macs (platforms.ts HOST_PLATFORMS). main.ts asks before anything else, so
// nothing of src/admin/ is loaded there.
import { isAdminCommand, isHiddenEntry } from './admin/commands.ts';

const DEVICE_ONLY =
  '这台机器只能作为设备接入，不能安装或管理主机：主机要装在 Apple 芯片的 Mac 上。\n' +
  '接入这台机器：在主机的网页打开「设备」→「添加设备」，把给出的命令拿到这里运行。';

/** Why `name` is refused on this machine; undefined where the host can run and for every other command. */
export function hostRefusal(
  name: string | undefined,
  { platform, arch }: { platform: string; arch: string } = process,
): string | undefined {
  if (platform === 'darwin' && arch === 'arm64') return undefined;
  return isAdminCommand(name) || isHiddenEntry(name) ? DEVICE_ONLY : undefined;
}
