import { loadConfig } from './config.ts';
import { consoleLogger } from './logger.ts';
import { type Runtime, createRuntime, startRuntime } from './runtime.ts';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const runtime = createRuntime(config);
  const { port } = await startRuntime(runtime);
  consoleLogger.info('vibench server is listening', { host: config.host, port, db: config.dbPath });

  process.once('SIGINT', () => void shutDown(runtime));
  process.once('SIGTERM', () => void shutDown(runtime));
}

async function shutDown(runtime: Runtime): Promise<void> {
  consoleLogger.info('shutting down');
  await runtime.close();
  process.exit(0);
}

main().catch((error: unknown) => {
  consoleLogger.error('could not start', { error: String(error) });
  process.exit(1);
});
