// JSONL bindings verified with codex-cli 0.161.0 (generate-ts --experimental).
import type { JsonObject } from '@vibench/protocol';
import type { RecordProcess } from '../../orphans.ts';
import { agentEnvironment } from '../environment.ts';
import { StdioRpc, type StdioRpcHandlers } from '../stdio-rpc.ts';

export { RpcError, type ProcessExit } from '../stdio-rpc.ts';
export type TransportHandlers = StdioRpcHandlers;

export interface RpcTransport {
  readonly pid: number;
  request(method: string, params: JsonObject, signal?: AbortSignal): Promise<unknown>;
  notification(method: string): void;
  respond(id: string | number, response: JsonObject): void | Promise<void>;
  close(): Promise<void>;
}

/**
 * env is added to the app-server's environment (agentEnvironment); the shell commands Codex runs inherit it.
 * config holds the `-c key=value` arguments of the app-server (the MCP servers of session.start, v23).
 * Only keys Codex knows: since 0.178.0 it exits on an unknown one.
 */
export type TransportFactory = (
  path: string,
  handlers: TransportHandlers,
  env?: Record<string, string>,
  config?: string[],
) => RpcTransport;

/** codex app-server: frames without a jsonrpc field, and SIGTERM as soon as its stdin is closed. */
export class StdioTransport implements RpcTransport {
  private readonly rpc: StdioRpc;

  constructor(
    path: string,
    handlers: TransportHandlers,
    env: Record<string, string> = {},
    timeoutMs = 25_000,
    record?: RecordProcess,
    config: string[] = [],
  ) {
    this.rpc = new StdioRpc(
      {
        agent: 'codex',
        name: 'Codex',
        command: path,
        args: ['app-server', '--listen', 'stdio://', ...config],
        env: agentEnvironment(env),
        jsonrpc: false,
        exitGraceMs: 0,
        timeoutMs,
        record,
      },
      handlers,
    );
  }

  get pid(): number {
    return this.rpc.pid;
  }

  request(method: string, params: JsonObject, signal?: AbortSignal): Promise<unknown> {
    return this.rpc.request(method, params, { signal });
  }

  notification(method: string): void {
    this.rpc.notification(method);
  }

  respond(id: string | number, response: JsonObject): Promise<void> {
    return this.rpc.respond(id, response);
  }

  close(): Promise<void> {
    return this.rpc.close();
  }
}
