import type { JsonObject } from '@vibench/protocol';
import { RpcError } from '../../src/agents/codex/transport.ts';
import { CommandError } from '../../src/errors.ts';
import { FakeCodex } from './fake-codex.ts';
import { fc } from './property.ts';

export const QUESTIONS = ['getAuthStatus', 'model/list', 'collaborationMode/list', 'config/read'] as const;
/** Asked by inspections only. The answer to account/read waits for the network (the workspace routing). */
export type Question = (typeof QUESTIONS)[number] | 'accountSession/list' | 'account/read';
/** What Codex answers, and the message the open is refused with because of it. */
export interface Outcome {
  answer: unknown;
  error?: string;
}

export const MODEL = 'gpt-6.1-sol';
export const EMAIL = 'fixture@example.test';
const session = (sessionId: string, email: string) => ({ sessionId, email, isActive: sessionId === 's1' });
const model = (id: string, effort: string) => ({
  model: id,
  displayName: id,
  isDefault: false,
  supportedReasoningEfforts: [{ reasoningEffort: effort }],
});
export const broken = (method: Question): Outcome => ({
  answer: new RpcError(-32603, `${method} broke`),
  error: `Codex ${method} rejected (-32603): ${method} broke`,
});
export const OUTCOMES: Record<Question, Outcome[]> = {
  getAuthStatus: [
    { answer: { authMethod: 'chatgpt', authToken: null, requiresOpenaiAuth: true } },
    { answer: { authMethod: null, authToken: null, requiresOpenaiAuth: false } },
    { answer: { authMethod: null, authToken: null, requiresOpenaiAuth: true }, error: 'Run codex login on the device' },
    { answer: { authMethod: null, authToken: null, requiresOpenaiAuth: null }, error: 'Run codex login on the device' },
    { answer: {}, error: 'Codex getAuthStatus: incompatible authMethod' },
    { answer: { authMethod: 'chatgpt' }, error: 'Codex getAuthStatus: incompatible requiresOpenaiAuth' },
    broken('getAuthStatus'),
  ],
  'accountSession/list': [
    { answer: { activeSessionId: 's1', sessions: [session('s0', 'other@example.test'), session('s1', EMAIL)] } },
    { answer: { activeSessionId: null, sessions: [] } },
    { answer: {}, error: 'Codex accountSession/list: incompatible sessions' },
    broken('accountSession/list'),
  ],
  'account/read': [
    { answer: { account: { type: 'chatgpt', email: EMAIL, planType: 'plus' }, requiresOpenaiAuth: true } },
    { answer: { account: null, requiresOpenaiAuth: true }, error: 'Run codex login on the device' },
    { answer: {}, error: 'Codex account/read: incompatible account' },
    broken('account/read'),
  ],
  'model/list': [
    { answer: { data: [model(MODEL, 'low')], nextCursor: null } },
    { answer: { data: [model('other', 'low')], nextCursor: null }, error: `Codex model is unavailable: ${MODEL}` },
    { answer: { data: [model(MODEL, 'high')], nextCursor: null }, error: `Codex ${MODEL} does not support effort low` },
    { answer: { data: null }, error: 'Codex model/list: incompatible data' },
    broken('model/list'),
  ],
  'collaborationMode/list': [
    { answer: { data: [{ mode: 'plan' }] } },
    { answer: { data: [] }, error: 'Codex collaborationMode/list does not offer plan mode' },
    { answer: null, error: 'Codex collaborationMode/list: incompatible data[].mode' },
    broken('collaborationMode/list'),
  ],
  'config/read': [
    { answer: { config: { mcp_servers: { theirs: {} } } } },
    { answer: { config: { mcp_servers: 'text' } }, error: 'Codex config/read: incompatible mcp_servers' },
    { answer: {}, error: 'Codex config/read: incompatible config' },
    broken('config/read'),
  ],
};

/** Holds the four questions until each is let go; everything else is answered at once. */
export class HeldCodex extends FakeCodex {
  held: { method: string; signal?: AbortSignal; letGo(): void }[] = [];
  /** How many questions were still open when the thread was asked for. */
  openAtThread?: number;

  constructor(
    private readonly outcomes: Record<Question, Outcome>,
    private readonly pages = 1,
  ) {
    super();
  }

  override request(method: string, params: JsonObject, signal?: AbortSignal): Promise<any> {
    this.calls.push({ method, params });
    if (method.startsWith('thread/')) this.openAtThread = this.held.length;
    if (!(method in OUTCOMES)) return Promise.resolve(this.result(method, params));
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    const answer = this.answer(method as Question, params);
    this.held.push({ method, signal, letGo: () => (answer instanceof Error ? reject(answer) : resolve(answer)) });
    signal?.addEventListener('abort', () => reject(new CommandError('agent_timeout', `Codex ${method} cancelled`)));
    return promise;
  }

  private answer(method: Question, params: JsonObject): unknown {
    const page = Number(params.cursor ?? 1);
    if (method === 'model/list' && page < this.pages)
      return { data: [model(`page-${page}`, 'low')], nextCursor: String(page + 1) };
    return this.outcomes[method].answer;
  }

  asked(): string[] {
    return this.held.map((question) => question.method);
  }

  threads(): string[] {
    return this.calls.map((call) => call.method).filter((method) => method.startsWith('thread/'));
  }
}

export const good = Object.fromEntries(Object.entries(OUTCOMES).map(([method, [first]]) => [method, first])) as Record<
  Question,
  Outcome
>;
export const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Lets the questions go in the order picks gives, those left after the run ended as well; the run's result or error. */
export async function answerAll<T>(rpc: HeldCodex, run: Promise<T>, picks: number[]): Promise<{ value?: T; error?: Error }> {
  let ended: { value?: T; error?: Error } | undefined;
  run.then(
    (value) => (ended = { value }),
    (error) => (ended = { error }),
  );
  for (let step = 0; step < 100; step++) {
    await tick();
    if (rpc.held.length) rpc.held.splice(picks[step % picks.length]! % rpc.held.length, 1)[0]!.letGo();
    else if (ended) return ended;
  }
  throw new Error('neither ended nor asked anything more');
}

const outcomesOf = (method: Question) => fc.constantFrom(...OUTCOMES[method]);
export const anyOutcomes: fc.Arbitrary<Record<Question, Outcome>> = fc.record({
  getAuthStatus: outcomesOf('getAuthStatus'),
  'accountSession/list': outcomesOf('accountSession/list'),
  'account/read': outcomesOf('account/read'),
  'model/list': outcomesOf('model/list'),
  'collaborationMode/list': outcomesOf('collaborationMode/list'),
  'config/read': outcomesOf('config/read'),
});
export const anyOrder = fc.array(fc.nat(11), { minLength: 1, maxLength: 8 });
