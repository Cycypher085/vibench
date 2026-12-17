import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import type { TestClaudeApiCredentialsError, TestClaudeApiCredentialsResult } from '@vibench/http';
import { HttpsProxyAgent } from 'https-proxy-agent';

const ANTHROPIC_MESSAGES = 'https://api.anthropic.com/v1/messages';
const MAX_REPLY_BYTES = 16 * 1024;
const TIMEOUT_MS = 10_000;
const MESSAGES: Record<TestClaudeApiCredentialsError, string> = {
  invalid_key: 'Claude API Key 无效',
  balance_low: 'Claude API 余额不足或账单不可用',
  network: '无法连接 Claude API，请检查网络或代理',
  upstream: 'Claude API 暂时无法完成测试',
};

interface AnthropicRequest {
  method: 'POST';
  headers: Record<string, string>;
  body: string;
  /** A redirect fails the request: the Key goes to the one upstream only. */
  redirect: 'error';
  signal: AbortSignal;
  /** Its user name and password are the proxy's: sent with the CONNECT only. */
  proxy?: URL;
}

export type AnthropicFetch = (url: string, init: AnthropicRequest) => Promise<Pick<Response, 'status' | 'body'>>;

/** One fixed upstream. An account Key and any proxy credentials stay on the outbound request. */
export class AnthropicHttp {
  private readonly proxyUrl: string | undefined;
  private readonly fetch: AnthropicFetch;
  private readonly closing = new AbortController();

  constructor(proxyUrl: string | undefined, fetcher: AnthropicFetch = anthropicHttpsFetch()) {
    this.proxyUrl = proxyUrl;
    this.fetch = fetcher;
  }

  async testKey(apiKey: string, clientSignal?: AbortSignal): Promise<TestClaudeApiCredentialsResult> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = AbortSignal.any([this.closing.signal, timeout, ...(clientSignal ? [clientSignal] : [])]);
    try {
      const proxy = this.proxyUrl === undefined ? undefined : parseProxy(this.proxyUrl);
      const response = await this.fetch(ANTHROPIC_MESSAGES, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'anthropic-version': '2023-06-01', 'x-api-key': apiKey },
        body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 1, messages: [{ role: 'user', content: 'Hi' }] }),
        redirect: 'error',
        signal,
        proxy,
      });
      if (![200, 400, 401, 402].includes(response.status)) {
        await response.body?.cancel();
        return failure(response.status === 407 ? 'network' : 'upstream');
      }

      const reply = await readReply(response.body);
      if (response.status === 200 && reply?.type === 'message') return { ok: true };
      if (response.status === 401 && reply?.error?.type === 'authentication_error') return failure('invalid_key');
      if (
        (response.status === 400 || response.status === 402) &&
        (reply?.error?.type === 'billing_error' ||
          (response.status === 400 &&
            reply?.error?.type === 'invalid_request_error' &&
            typeof reply.error.message === 'string' &&
            /^your credit balance is too low\b/i.test(reply.error.message)))
      )
        return failure('balance_low');
      return failure('upstream');
    } catch (error) {
      // JSON errors, fetch errors, and proxy errors can quote input or upstream text.
      return failure(error instanceof SyntaxError ? 'upstream' : 'network');
    }
  }

  async close(): Promise<void> {
    this.closing.abort();
  }
}

/** Throws for a login that cannot be decoded, before anything is connected. */
function parseProxy(proxy: string): URL {
  const url = new URL(proxy);
  decodeURIComponent(url.username);
  decodeURIComponent(url.password);
  return url;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/**
 * The transport, node:https and https-proxy-agent (as Web Push does it), the same on Node and Bun. Not fetch: Bun
 * ignores undici's dispatcher, and its own fetch drops even an explicit proxy when NO_PROXY matches the target
 * (server-on-bun M1), which would send the Key straight to Anthropic past the configured proxy.
 * `tls.ca` is for the tests' own upstream.
 */
export function anthropicHttpsFetch(tls: { ca?: string } = {}): AnthropicFetch {
  return (url, { method, headers, body, signal, proxy }) =>
    new Promise((resolve, reject) => {
      signal.throwIfAborted();
      // Ends a connection still waiting for the proxy's CONNECT answer: the request has no socket to destroy yet.
      const connecting = new AbortController();
      let connected = proxy === undefined;
      let refused = false;
      let response: IncomingMessage | undefined;
      // Either part of the proxy login may be empty; the agent puts it on the CONNECT, never on the request.
      const agent = proxy && new HttpsProxyAgent(proxy, { signal: connecting.signal });
      const request = httpsRequest(url, {
        method,
        headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) },
        agent,
        ...tls,
      });
      request.once('proxyConnect', (connect: { statusCode: number }) => {
        connected = true;
        // The agent replays the proxy's refusal as if it were the upstream's answer; it is not one.
        refused = connect.statusCode !== 200;
      });
      request.on('error', reject);
      request.on('response', (incoming) => {
        const status = incoming.statusCode!;
        if (refused || REDIRECTS.has(status)) {
          incoming.destroy();
          reject(new Error(refused ? 'proxy_refused' : 'redirect_refused'));
          return;
        }
        response = incoming;
        // The reply is over, read or dropped: nothing left to abort, so let go of the signal before its timeout does.
        incoming.once('close', () => signal.removeEventListener('abort', abort));
        resolve({ status, body: Readable.toWeb(incoming) as ReadableStream<Uint8Array> });
      });
      const abort = () => {
        reject(signal.reason);
        if (!connected) connecting.abort();
        response?.destroy(signal.reason);
        request.destroy();
      };
      signal.addEventListener('abort', abort, { once: true });
      request.once('close', () => {
        if (!response) signal.removeEventListener('abort', abort);
      });
      request.end(body);
    });
}

function failure(code: TestClaudeApiCredentialsError): TestClaudeApiCredentialsResult {
  return { ok: false, error: { code, message: MESSAGES[code] } };
}

type UpstreamReply = { type?: unknown; error?: { type?: unknown; message?: unknown } };

async function readReply(body: ReadableStream<Uint8Array> | null): Promise<UpstreamReply | undefined> {
  if (!body) return;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REPLY_BYTES) {
      await reader.cancel();
      return;
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as UpstreamReply;
}
