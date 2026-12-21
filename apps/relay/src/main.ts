import { relayOrigins } from './origins.ts';
import { parseArgs } from 'node:util';
import { startRelay } from './server.ts';
try {
  process.umask(0o077);
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((v, i) => !(v === '--' && i === 0)),
    options: {
      origin: { type: 'string', multiple: true },
      db: { type: 'string', default: '/var/lib/vibench-relay/relay.sqlite' },
      socket: { type: 'string', default: '/run/vibench-relay/admin.sock' },
      port: { type: 'string', default: '4640' },
      'trust-proxy': { type: 'boolean' },
      'access-sync': { type: 'boolean' },
      'host-limit': { type: 'string' },
    },
  });
  const secret = process.env.ACCESS_SYNC_SECRET;
  const sync =
    values['access-sync'] && secret && secret.length >= 32
      ? {
          secret,
          failed: () => process.stderr.write('access_sync_failed\n'),
        }
      : undefined;
  if (values['access-sync'] && !sync) process.stderr.write('access_sync_disabled\n');
  const hostLimit = values['host-limit'] === undefined ? undefined : Number(values['host-limit']);
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid_port');
  const runtime = await startRelay({
    origins: relayOrigins(values.origin),
    db: values.db!,
    socketPath: values.socket!,
    port,
    hostLimit,
    trustProxy: values['trust-proxy'],
    sync,
    onFatal: () => {
      process.stderr.write('relay_persistence_failed\n');
      process.exitCode = 1;
    },
    config: { log: (event) => process.stdout.write(JSON.stringify(event) + '\n') },
  });
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      void runtime.close().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  process.stdout.write('{"code":"listening"}\n');
} catch {
  process.stderr.write('relay_start_failed\n');
  process.exitCode = 1;
}
