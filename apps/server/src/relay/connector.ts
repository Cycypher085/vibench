import type { RelayData } from './data.ts';
import { machineHeaders } from './machine.ts';
import WebSocket from 'ws-npm';
import { mobileAgent, mobileTransport } from './mobile-agent.ts';
import { randomUUID } from 'node:crypto';
import type { VersionInfo } from '@vibench/http';
import {
  RELAY_PROTOCOL,
  RELAY_SUBPROTOCOL,
  RELAY_JSON_MAX_BYTES,
  parseRelayText,
  relayServerSchema,
  relayCloseCodes,
  type RelayControl,
  type RelayErrorCode,
} from '@vibench/connection/relay';
import type { Registration, RelayStatus } from './state.ts';
import type { Logger } from '../logger.ts';

const terminalCodes = new Set<RelayErrorCode>([
  'host_revoked',
  'host_unauthorized',
  'host_replaced',
  'invalid_message',
  'unsupported_relay_protocol',
]);
/**
 * Refusals (reject) go out at most this fast; past it the incoming is dropped and the relay's attach deadline ends the
 * pair. Anyone who knows the hostId can make devices arrive as fast as the relay admits them, and a reject for each
 * one used to spend the control budget the relay gives this host until it closed the control (security review #2).
 */
const REJECT_LIMITS = { perSecond: 10, burst: 20 } as const;
/** Failing to understand the relay is not the relay rejecting this host: reconnect, never stop for good (review A-O5). */
const UNEXPECTED = 'unexpected_relay_message';
export interface ConnectorOptions {
  machine?: string;
  retryBaseMs?: number;
  random?: () => number;
  heartbeatMs?: number;
  timeoutMs?: number;
  logger?: Logger;
  /** Device channels for one relay generation; absent means every incoming is rejected. */
  createData?: () => RelayData;
}
export function retryDelay(attempt: number, random: number, base = 1000): number {
  return Math.round(Math.min(30000, base * 2 ** Math.min(attempt, 5)) * (0.8 + 0.4 * random));
}
// Only an observed 429 changes the handshake backoff. A network error or an
// abnormal close contains no evidence about a daily limit or a user's identity.
export function refusalDelay(header: string | undefined, random: number) {
  const seconds = header && /^\d{1,8}$/.test(header) ? Number(header) : 0;
  return Math.min(300000, Math.max(seconds * 1000, 30000 + Math.round(random * 15000)));
}
// Only the isolated page relay has a known 60 s host lease. Leave 20 s for
// network jitter and event-loop stalls. Honour other server cadences as sent.
export function pageRelayInterval(announced: number, isolated: boolean) {
  return isolated && announced === 20000 ? 40000 : announced;
}
export function pageRefusalWait(retry: number, consecutive: number) {
  return Math.min(300000, retry * 2 ** Math.min(4, Math.max(0, consecutive - 1)));
}
export class Connector {
  private ws?: WebSocket;
  private retry?: NodeJS.Timeout;
  private heartbeat?: NodeJS.Timeout;
  private deadline?: NodeJS.Timeout;
  private stopped = true;
  private data?: RelayData;
  private attempt = 0;
  private throttles = 0;
  private state: RelayStatus['connection'] = 'stopped';
  private error: string | null = null;
  private readonly registration: Registration;
  private readonly versions: VersionInfo;
  private readonly terminal: (code: RelayErrorCode) => void;
  private readonly options: ConnectorOptions;
  constructor(
    registration: Registration,
    versions: VersionInfo,
    terminal: (code: RelayErrorCode) => void,
    options: ConnectorOptions = {},
  ) {
    this.registration = registration;
    this.versions = versions;
    this.terminal = terminal;
    this.options = options;
  }
  status() {
    return { connection: this.state, lastError: this.error, devices: this.data?.size ?? 0 };
  }
  start() {
    this.stopped = false;
    this.connect();
  }
  stop() {
    this.stopped = true;
    this.closeData();
    clearTimeout(this.retry);
    clearTimeout(this.deadline);
    clearInterval(this.heartbeat);
    this.ws?.terminate();
    this.ws = undefined;
    this.state = 'stopped';
  }
  private closeData() {
    this.data?.close();
    this.data = undefined;
  }
  private connect() {
    if (this.stopped) return;
    this.state = 'connecting';
    let readyAt = 0,
      generation: string | undefined,
      refused = 0,
      retryAfter = 0,
      failure: RelayErrorCode | typeof UNEXPECTED | undefined;
    let nonce: string | undefined,
      pongAt = Date.now();
    let rejects: number = REJECT_LIMITS.burst,
      rejectAt = Date.now();
    const endpoint = mobileTransport(this.registration.relayUrl);
    const pageRelay = endpoint !== this.registration.relayUrl && !!process.env.VIBENCH_COMPANION_EDGE;
    const ws = new WebSocket(endpoint, RELAY_SUBPROTOCOL, {
      headers: machineHeaders(this.options.machine),
      ...mobileAgent(this.registration.relayUrl),
      perMessageDeflate: false,
      maxPayload: RELAY_JSON_MAX_BYTES,
      handshakeTimeout: 5000,
      followRedirects: false,
    });
    this.ws = ws;
    const fail = (code: RelayErrorCode | typeof UNEXPECTED) => {
      if (this.ws !== ws || this.stopped) return;
      this.closeData();
      failure = code;
      this.error = code;
      this.state = 'error';
      if (code !== UNEXPECTED && terminalCodes.has(code)) {
        this.stopped = true;
        try {
          this.terminal(code);
        } catch {
          this.error = 'state_error';
        }
      }
      ws.terminate();
    };
    const sendControl = (message: RelayControl) => {
      if (message.kind === 'reject') {
        const now = Date.now();
        rejects = Math.min(REJECT_LIMITS.burst, rejects + ((now - rejectAt) * REJECT_LIMITS.perSecond) / 1000);
        rejectAt = now;
        if (rejects < 1) return;
        rejects--;
      }
      ws.send(JSON.stringify(message));
    };
    this.deadline = setTimeout(() => fail('timeout'), this.options.timeoutMs ?? 5000);
    ws.on('open', () =>
      ws.send(
        JSON.stringify({
          kind: 'host',
          relayProtocol: RELAY_PROTOCOL,
          hostId: this.registration.hostId,
          credential: this.registration.credential,
          versions: this.versions,
        }),
      ),
    );
    ws.on('message', (data, binary) => {
      if (this.ws !== ws || this.stopped) return;
      // Network callback is the parse/persistence error boundary; never expose exception text.
      try {
        if (binary) return fail(UNEXPECTED);
        const m = parseRelayText(data.toString(), relayServerSchema);
        if (m.kind === 'error') {
          retryAfter = m.retryAfterMs ?? 0;
          return fail(m.code);
        }
        if (m.kind === 'host_ready' && !generation) {
          clearTimeout(this.deadline);
          generation = m.generation;
          this.throttles = 0;
          readyAt = Date.now();
          pongAt = readyAt;
          this.state = 'connected';
          this.error = null;
          this.data = this.options.createData?.();
          this.heartbeat = setInterval(() => {
            if (Date.now() - pongAt >= (this.options.timeoutMs ?? 60000)) return fail('timeout');
            if (!nonce) {
              nonce = randomUUID();
              ws.send(JSON.stringify({ kind: 'ping', nonce }));
            }
          }, this.options.heartbeatMs ?? pageRelayInterval(m.heartbeatMs, pageRelay));
          return;
        }
        if (!generation) return fail(UNEXPECTED);
        if (m.kind === 'ping') ws.send(JSON.stringify({ kind: 'pong', nonce: m.nonce }));
        else if (m.kind === 'pong' && m.nonce === nonce) {
          nonce = undefined;
          pongAt = Date.now();
        } else if (m.kind === 'incoming' && m.generation === generation) {
          const data = this.data;
          if (!data) sendControl({ kind: 'reject', connectionId: m.connectionId, code: 'tunnel_unavailable' });
          // Control messages of a channel are dropped once its generation's control connection is gone.
          else data.accept(this.registration, m, (message) => {
            if (this.ws === ws && !this.stopped && this.data === data) sendControl(message);
          });
        } else fail(UNEXPECTED);
      } catch {
        fail(UNEXPECTED);
      }
    });
    // Set here too, not left to 'error': after terminate() in `unexpected-response` Bun emits no 'error'.
    const unreachable = () => {
      if (this.ws === ws && !this.stopped) {
        this.error = refused ? 'http_429' : 'relay_unreachable';
        this.state = 'error';
      }
    };
    ws.on('unexpected-response', (_request, response) => {
      // Bun otherwise reports close 1002. A refusal is not a revoked registration.
      if (response.statusCode === 429) {
        refused = refusalDelay(response.headers?.['retry-after'], (this.options.random ?? Math.random)());
        if (pageRelay) refused = pageRefusalWait(refused, ++this.throttles);
      }
      this.options.logger?.warn('relay refused the connection', { status: response.statusCode });
      unreachable();
      ws.terminate();
    });
    ws.on('error', unreachable);
    ws.on('close', (code, reason) => {
      if (this.ws !== ws) return;
      if (!refused) this.throttles = 0;
      this.closeData();
      clearTimeout(this.deadline);
      clearInterval(this.heartbeat);
      this.ws = undefined;
      if (this.stopped) return;
      // The error envelope can be lost. Only a known reason with its matching close code is authoritative.
      const reasonCode = reason.toString() as RelayErrorCode;
      if (!failure && terminalCodes.has(reasonCode) && relayCloseCodes[reasonCode] === code) {
        this.error = reasonCode;
        this.state = 'error';
        this.stopped = true;
        try {
          this.terminal(reasonCode);
        } catch {
          this.error = 'state_error';
        }
        return;
      }
      this.state = 'error';
      this.error ??= 'relay_disconnected';
      if (readyAt && Date.now() - readyAt >= 60000) this.attempt = 0;
      const delay = Math.max(
        refused,
        Math.min(60000, retryAfter),
        retryDelay(this.attempt++, (this.options.random ?? Math.random)(), this.options.retryBaseMs),
      );
      this.retry = setTimeout(() => this.connect(), delay);
    });
  }
}
