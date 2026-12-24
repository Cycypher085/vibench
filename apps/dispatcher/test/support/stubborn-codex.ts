import { join } from 'node:path';
import { CodexDriver } from '../../src/agents/codex/driver.ts';
import type { RpcTransport } from '../../src/agents/codex/transport.ts';
import { agentEnvironment } from '../../src/agents/environment.ts';
import { StdioRpc } from '../../src/agents/stdio-rpc.ts';
import { createLogger } from '../../src/log.ts';
import { processRecorder } from '../../src/orphans.ts';

/**
 * A driver whose Codex is the real process of codex-stubborn.sh, recorded in dir. No fixed wait is left in ending it:
 * SIGKILL follows SIGTERM at once, and the end is waited for however slow the machine is.
 */
export function stubbornCodex(dir: string) {
  const record = processRecorder(dir, createLogger('error'));
  let pid = 0;
  const driver = new CodexDriver(
    () => join(import.meta.dirname, 'codex-stubborn.sh'),
    (command, handlers, env): RpcTransport => {
      const rpc = new StdioRpc(
        {
          agent: 'codex',
          name: 'Codex',
          command,
          args: [],
          env: agentEnvironment(env),
          jsonrpc: false,
          exitGraceMs: 0,
          signalWaitMs: { term: 0, kill: 60_000 },
          timeoutMs: 60_000,
          record,
        },
        handlers,
      );
      pid = rpc.pid;
      return {
        pid,
        request: (method, params, signal) => rpc.request(method, params, { signal }),
        notification: (method) => rpc.notification(method),
        respond: (id, response) => rpc.respond(id, response),
        close: () => rpc.close(),
      };
    },
    undefined,
    undefined,
    0,
  );
  return { driver, pid: () => pid };
}
