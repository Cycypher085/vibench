import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PROTOCOL_VERSION } from '@vibench/protocol';
import type { Config } from '../config.ts';
import { AppError } from '../errors.ts';
import { binaryResponse } from './binary-download.ts';

// The dispatcher a device downloads. Its version is the installed one (config.version) or, in a checkout,
// apps/dispatcher/package.json's, read when asked like the command line's (cli-download.ts): an import would be
// baked into a bundle, and the bundle has no package.json to agree with.

const DEFAULT_BINARY = fileURLToPath(new URL('../../../dispatcher/dist/vibench-dispatcher', import.meta.url));
const DEFAULT_PACKAGE = fileURLToPath(new URL('../../../dispatcher/package.json', import.meta.url));

/** The version of the dispatcher this server hands out; undefined when it cannot tell. */
function dispatcherVersion(config: Config): string | undefined {
  if (config.version !== undefined) return config.version;
  const path = config.dispatcherPackage ?? DEFAULT_PACKAGE;
  if (!existsSync(path)) return undefined;
  const { version } = JSON.parse(readFileSync(path, 'utf8')) as { version?: unknown };
  return typeof version === 'string' && version !== '' ? version : undefined;
}

/** Public artifact boundary; hash and body are of the same file (binary-download.ts). */
export async function downloadDispatcher(config: Config, method: string): Promise<Response> {
  const version = dispatcherVersion(config);
  if (version === undefined)
    throw new AppError(404, 'dispatcher_unavailable', 'Dispatcher 不可用：读不到 apps/dispatcher/package.json 里的版本号');
  try {
    return await binaryResponse(config.dispatcherBinary ?? DEFAULT_BINARY, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="vibench-dispatcher"',
      'X-Vibench-Version': version,
      'X-Vibench-Protocol': String(PROTOCOL_VERSION),
      'Cache-Control': 'no-store',
    }, method);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      throw new AppError(404, 'dispatcher_binary_missing', 'Dispatcher 二进制不存在，请先编译并配置 VIBENCH_DISPATCHER_BINARY');
    throw error;
  }
}
