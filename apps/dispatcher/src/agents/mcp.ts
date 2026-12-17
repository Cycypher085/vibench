// The MCP servers of session.start (protocol v23): which hosts they may be on, and what NO_PROXY gets.
// The dispatcher decides the hosts, not the server: the servers are let past the Claude proxy.
import type { McpServer } from '@vibench/protocol';
import { CommandError } from '../errors.ts';

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

/** The host of an address as NO_PROXY and the host check take it: no port, no brackets around IPv6, lower case. */
export function mcpHost(url: string): string {
  return new URL(url).hostname.replace(/^\[(.*)\]$/, '$1');
}

/** The hosts of a session's MCP servers, each once, in their order. */
export function mcpHosts(servers: readonly McpServer[] | undefined): string[] {
  return [...new Set((servers ?? []).map((server) => mcpHost(server.url)))];
}

/** Loopback, or the host this dispatcher reaches the server at (the host of server_url). */
export function allowedMcpHost(host: string, serverHost: string | undefined): boolean {
  return LOOPBACK.has(host) || host === serverHost;
}

/** Each credential variable a server names is in the session's env: the Agent reads the value from there. */
export function assertMcpCredentials(
  servers: readonly McpServer[] | undefined,
  env: Record<string, string> | undefined,
): void {
  for (const server of servers ?? [])
    if (server.bearerTokenEnv !== undefined && env?.[server.bearerTokenEnv] === undefined)
      throw new CommandError(
        'invalid_command',
        `MCP server ${server.name}: bearerTokenEnv ${server.bearerTokenEnv} is not in the session's env`,
      );
}
