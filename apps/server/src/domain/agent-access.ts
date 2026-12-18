import { createHmac, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { crdWorkerSessions } from '@vibench/coordinator';
import { vibenchPaths } from '@vibench/home';
import type { Config } from '../config.ts';
import type { Tx } from '../db/client.ts';
import { devices, sessions } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import type { CliClient, IssueCreator } from '@vibench/http';
import type { IssueRow, SessionRow } from './views.ts';
import { vibenchHomeOf } from './devices.ts';

// How the agent of a Vibench session reaches the server with the `vibench` command line
// (kb/docs/server-api.md, "Agent 命令行"). Sessions opened with cliEnv get the credential
// derived from the Server's agent key. The device reuses it when resuming the same session.

/**
 * The variables the command line reads. No KEY, SECRET or TOKEN in the names: Codex's
 * shell_environment_policy may drop such variables from the shell of its tools.
 */
export type AgentEnv = {
  VIBENCH_URL: string;
  VIBENCH_SESSION: string;
  VIBENCH_SESSION_AUTH: string;
};

/** Where a session on a device runs the command line; null when it cannot use it. */
export type CliLocator = (tx: Tx, deviceId: string) => string | null;

/** The credential of a session: base64url(HMAC-SHA256(secret, 'vibench-cli:' + sessionId)). */
export function cliCredential(secret: string, sessionId: string): string {
  return createHmac('sha256', secret).update(`vibench-cli:${sessionId}`).digest('base64url');
}

export function verifyCredential(secret: string, sessionId: string, given: string): boolean {
  const expected = Buffer.from(cliCredential(secret, sessionId));
  const actual = Buffer.from(given);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function invalidCredential() {
  return new AppError(401, 'invalid_agent_credential', '凭据和会话对不上，或者会话不存在');
}

/** Identify the caller. Each endpoint must explicitly allow its kind of session. */
export function authenticateAgentSession(
  tx: Tx,
  secret: string,
  sessionId?: string,
  authorization?: string,
): { kind: 'issue'; session: SessionRow } | { kind: 'worker'; coordinatorId: string; worker: string } {
  const given = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined;
  if (!sessionId || !given || !verifyCredential(secret, sessionId, given)) throw invalidCredential();
  const session = tx.select().from(sessions).where(eq(sessions.id, sessionId)).get();
  if (session) return { kind: 'issue', session };
  const owner = tx
    .select({ coordinatorId: crdWorkerSessions.coordinatorId, worker: crdWorkerSessions.name })
    .from(crdWorkerSessions)
    .where(eq(crdWorkerSessions.sessionId, sessionId))
    .get();
  if (!owner) throw invalidCredential();
  return { kind: 'worker', ...owner };
}

/** Existing project API routes accept Issue sessions only. */
export function authenticateSession(tx: Tx, secret: string, sessionId?: string, authorization?: string): SessionRow {
  const caller = authenticateAgentSession(tx, secret, sessionId, authorization);
  if (caller.kind !== 'issue') throw invalidCredential();
  return caller.session;
}

export function codingAuthor(session: SessionRow, issue: Pick<IssueRow, 'id' | 'number'>): Extract<IssueCreator, { type: 'agent' }> | undefined {
  if (session.role !== 'coding') return undefined;
  return { type: 'agent', issueId: issue.id, issueNumber: issue.number, sessionId: session.id, sessionName: session.name };
}

export function clientAuthor(client: CliClient): Extract<IssueCreator, { type: 'client' }> {
  return { type: 'client', clientId: client.id, name: client.name };
}

/** Says whether the dispatcher of a device connected from the server's own machine (DispatcherGateway). */
export interface ConnectionOrigins {
  isLoopback(deviceId: string): boolean;
}

/** The address, credential and command line path the agents on each device get. */
export class AgentAccess {
  private readonly config: Pick<Config, 'agentKey' | 'publicUrl'>;
  private readonly origins: ConnectionOrigins;
  /** The port the server listens on: known once it listens, which the configured 0 of tests is not. */
  private readonly port: () => number;

  constructor(config: Pick<Config, 'agentKey' | 'publicUrl'>, origins: ConnectionOrigins, port: () => number) {
    this.config = config;
    this.origins = origins;
    this.port = port;
  }

  /**
   * The server as the agents on the device reach it: over loopback when its dispatcher runs on this
   * machine, since a Mac cannot reach its own tailnet address; the public address otherwise.
   * undefined when there is none.
   */
  serverUrl(deviceId: string): string | undefined {
    if (this.origins.isLoopback(deviceId)) return `http://127.0.0.1:${this.port()}`;
    return this.config.publicUrl?.replace(/\/+$/, '');
  }

  /** What session.start puts in the agent's environment; undefined when the device has no address to use. */
  agentEnv(deviceId: string, sessionId: string): AgentEnv | undefined {
    const url = this.serverUrl(deviceId);
    if (url === undefined) return undefined;
    return {
      VIBENCH_URL: url,
      VIBENCH_SESSION: sessionId,
      VIBENCH_SESSION_AUTH: cliCredential(this.config.agentKey, sessionId),
    };
  }

  /**
   * The command line in the device's Vibench home (vibenchHomeOf), where the install script and `install-local`
   * put it; under ~/.vibench when the device reported neither its Vibench home nor HOME.
   */
  cliPath: CliLocator = (tx, deviceId) => {
    if (this.serverUrl(deviceId) === undefined) return null;
    const row = tx
      .select({ vibenchHome: devices.vibenchHome, home: devices.home })
      .from(devices)
      .where(eq(devices.id, deviceId))
      .get();
    return vibenchPaths((row && vibenchHomeOf(row)) ?? '~/.vibench').cli;
  };
}
