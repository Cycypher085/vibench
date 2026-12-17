import type { Logger } from './log.ts';

/**
 * What SIGTERM and SIGINT do: the first ends the sessions through dispatcher.shutdown(), after which
 * dispatcher.run() returns and the process exits 0; a second one exits at once with 130.
 * This is the top level for shutdown: a step that fails is logged here in one line and the process
 * exits 1, instead of an unhandled rejection that Bun dumps with its stack.
 */
export function shutdownOnSignal(
  dispatcher: { shutdown(): Promise<void> },
  log: Logger,
  exit: (code: number) => void = process.exit,
): (signal: string) => void {
  let stopping = false;
  return (signal) => {
    if (stopping) return exit(130);
    stopping = true;
    log.info('shutting down, stopping claude sessions', { signal });
    dispatcher.shutdown().catch((error: unknown) => {
      log.error('shutdown failed, exiting', {
        error: error instanceof Error ? error.message : String(error),
        ...(error instanceof Error && { stack: error.stack }),
      });
      exit(1);
    });
  };
}
