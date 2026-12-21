import { startRelay } from '../../src/server.ts';
const runtime = await startRelay({
  db: process.argv[2]!,
  socketPath: process.argv[3]!,
  port: 0,
  hostLimit: process.argv[4] ? Number(process.argv[4]) : undefined,
});
process.stdout.write(JSON.stringify({ ready: true, port: runtime.port }) + '\n');
