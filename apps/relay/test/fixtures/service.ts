import { startRelay } from '../../src/server.ts';
const runtime = await startRelay({ db: process.argv[2]!, socketPath: process.argv[3]!, port: 0 });
process.stdout.write(JSON.stringify({ ready: true, port: runtime.port }) + '\n');
