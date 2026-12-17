// The release build's check of an unpacked package (src/smoke.ts), run by the package's own bin/vibench:
//   bin/vibench __server-cli smoke <package root> [--version <semver>]
// One JSON line on standard output when every check passed; exit code 1 and {"error","message"} on standard error
// when not. The Server's logs go to standard error.

import { parseArgs } from 'node:util';
import type { Logger } from '../logger.ts';
import { smoke } from '../smoke.ts';

const stderrLogger: Logger = {
  info: (message, fields) => console.error(JSON.stringify({ level: 'info', message, ...fields })),
  warn: (message, fields) => console.error(JSON.stringify({ level: 'warn', message, ...fields })),
  error: (message, fields) => console.error(JSON.stringify({ level: 'error', message, ...fields })),
};

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    allowPositionals: true,
    options: { version: { type: 'string' } },
  });
  if (positionals.length !== 1) throw new Error('usage: smoke <package root> [--version <semver>]');
  console.log(JSON.stringify(await smoke(positionals[0]!, { version: values.version, logger: stderrLogger })));
}

main().catch((error: unknown) => {
  console.error(JSON.stringify({ error: 'smoke_failed', message: (error as Error).message }));
  process.exitCode = 1;
});
