// Keeps a real claude on this machine, for the scripts that say they spend no usage (scripts/start-bench.ts,
// claude-runtime-probe.ts, the policy case of reporter-probe.ts). Two halves, and the second does not rely on the
// first: requests go to a local API, and everything else goes to a proxy that refuses it.
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { createServer } from 'node:net';

const LOOPBACK = '127.0.0.1,localhost';

/**
 * The driver's SDK options with claude's API at `apiUrl`. In the settings env, not in the process env: the driver
 * takes ANTHROPIC_BASE_URL out of the process env and clears it in the settings (auth.ts), so an address given there
 * is lost and the requests go to the real Claude (#131). The same layer lets loopback past the proxy.
 */
export function atLocalApi(options: Options, apiUrl: string): Options {
  const settings = options.settings as { env: Record<string, string> };
  const env = { ...settings.env, ANTHROPIC_BASE_URL: apiUrl, NO_PROXY: LOOPBACK, no_proxy: LOOPBACK };
  return { ...options, settings: { ...settings, env } };
}

export interface RefusingProxy {
  url: string;
  /** How often each host was asked for, `host:port`. None of it was connected to. */
  refused: Map<string, number>;
  stop(): void;
}

/** A proxy that answers 403 to everything. claude goes on without what it cannot fetch: telemetry, feature flags, sync. */
export async function refusingProxy(): Promise<RefusingProxy> {
  const refused = new Map<string, number>();
  const server = createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', (chunk) => {
      const target = chunk.toString('latin1').split(' ')[1] ?? '?';
      refused.set(target, (refused.get(target) ?? 0) + 1);
      socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return { url: `http://127.0.0.1:${port}`, refused, stop: () => void server.close() };
}

export function refusedText(proxy: RefusingProxy): string {
  const hosts = [...proxy.refused].map(([host, times]) => `${host} ×${times}`);
  return `refused by the local proxy, never reached: ${hosts.join(', ') || 'nothing'}`;
}

/** A request of the session's turn: the ones without tools are for a title or a summary. */
export interface ApiRequest {
  model: string;
  tools: { name: string }[];
  /** What the tools of the last answer returned, in the order they were called. */
  results: { text: string; failed: boolean }[];
  /** The system prompt and the messages, as JSON. */
  text: string;
  /** When it came, performance.now(). */
  at: number;
}
/** What the model says: a text ends the turn, a tool is called. */
export type Block = { text: string } | { tool: string; input: object };

/** The Messages API of a model that says what `answer` returns for the nth request (from 0) that offers tools. */
export function localApi(answer: (request: ApiRequest, n: number) => Block) {
  const requests: ApiRequest[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const at = performance.now();
      if (request.method !== 'POST' || new URL(request.url).pathname !== '/v1/messages')
        return new Response('{}', { status: 404 });
      const body = (await request.json()) as {
        model: string;
        tools?: { name: string }[];
        messages: Message[];
        system?: unknown;
      };
      if (!body.tools?.length) return reply(body.model, { text: 'ok' });
      const { model, tools, messages, system } = body;
      const results = toolResults(messages);
      const seen = { model, tools, results, text: JSON.stringify([system, messages]), at };
      requests.push(seen);
      return reply(model, answer(seen, requests.length - 1));
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, requests, stop: () => server.stop(true) };
}

interface Message {
  role: string;
  content: string | ContentBlock[];
}
interface ContentBlock {
  type: string;
  text?: string;
  content?: string | ContentBlock[];
  is_error?: boolean;
}

/** Of the last answer: claude may put messages of its own after them. */
function toolResults(messages: Message[]): ApiRequest['results'] {
  const text = ({ content = '' }: ContentBlock) =>
    typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('');
  return messages
    .slice(messages.findLastIndex(({ role }) => role === 'assistant') + 1)
    .flatMap(({ content }) => (typeof content === 'string' ? [] : content))
    .filter(({ type }) => type === 'tool_result')
    .map((block) => ({ text: text(block), failed: block.is_error === true }));
}

let replies = 0;
function reply(model: string, block: Block): Response {
  const id = `${++replies}`;
  const tool = 'tool' in block;
  const events: [string, object][] = [
    [
      'message_start',
      {
        message: {
          id: `msg_${id}`,
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
    ],
    [
      'content_block_start',
      {
        index: 0,
        content_block: tool
          ? { type: 'tool_use', id: `toolu_${id}`, name: block.tool, input: {} }
          : { type: 'text', text: '' },
      },
    ],
    [
      'content_block_delta',
      {
        index: 0,
        delta: tool
          ? { type: 'input_json_delta', partial_json: JSON.stringify(block.input) }
          : { type: 'text_delta', text: block.text },
      },
    ],
    ['content_block_stop', { index: 0 }],
    [
      'message_delta',
      { delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } },
    ],
    ['message_stop', {}],
  ];
  const text = events.map(([type, data]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`).join('');
  return new Response(text, { headers: { 'content-type': 'text/event-stream' } });
}
