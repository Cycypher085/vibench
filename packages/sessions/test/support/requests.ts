import type { SessionsEvent } from '../../src/index.ts';
import { claude, type NativeEvent } from '../../src/testing.ts';
import type { RequestReply } from '../../src/types.ts';
import { DEVICE, type Rig, openSession } from './host.ts';

// Sessions whose requests are asked about (launch.requests 'ask', issue-on-sessions.md 问题 2「请求」): what the
// request tests share.

/** A session that asks, started and running. */
export async function askSession(
  r: Rig,
  launch: Record<string, unknown> = {},
  agent: 'claude' | 'codex' = 'claude',
): Promise<string> {
  const id = openSession(r, { agent, launch: { requests: 'ask', ...launch } });
  await r.settle();
  r.runner
    .device(DEVICE)
    .emit(
      id,
      agent === 'claude'
        ? claude.started()
        : { name: 'session.started', payload: { agentSessionId: 'codex-thread', cwd: '/tmp/work' } },
    );
  await r.settle();
  return id;
}

export const QUESTION_INPUT = {
  questions: [
    {
      question: 'Which colour?',
      header: 'Colour',
      options: [
        { label: 'Red', description: 'red' },
        { label: 'Blue', description: 'blue' },
      ],
      multiSelect: false,
    },
  ],
};

/** claude asks a question with its tool call (toolUseId) before it. */
export function ask(r: Rig, sessionId: string, requestId: string, toolUseId = `tu_${requestId}`): void {
  const device = r.runner.device(DEVICE);
  device.emit(sessionId, claude.toolCall(toolUseId, 'AskUserQuestion', QUESTION_INPUT));
  device.emit(sessionId, request(requestId, 'AskUserQuestion', QUESTION_INPUT, toolUseId));
}

export function request(
  requestId: string,
  name: string,
  input: Record<string, unknown>,
  toolUseId?: string,
): NativeEvent {
  return { name: 'session.request', payload: { requestId, name, input, ...(toolUseId ? { toolUseId } : {}) } };
}

export function cancelled(requestId: string, reason: string): NativeEvent {
  return { name: 'session.request_cancelled', payload: { requestId, reason } };
}

export function toolError(toolUseId: string, text = 'denied'): NativeEvent {
  return {
    name: 'session.message',
    payload: {
      message: {
        type: 'user',
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: toolUseId, content: text, is_error: true }],
        },
      },
    },
  };
}

let replies = 0;
/** An answer; native null: there is none, the message goes. */
export function reply(native: Record<string, unknown> | null, extra: Partial<RequestReply> = {}): RequestReply {
  replies += 1;
  return {
    inputId: `11111111-1111-4111-8111-${String(replies).padStart(12, '0')}`,
    native,
    message: { text: 'Red', origin: 'question_answer', interrupt: false },
    submission: { answers: [{ question: 'q', labels: ['Red'] }] },
    ...extra,
  };
}

export function answer(r: Rig, sessionId: string, requestId: string, answerReply: RequestReply): string {
  return r.db.transaction((tx) => r.sessions.answer(tx, sessionId, requestId, answerReply));
}

/** The request's item as the timeline has it. */
export function requestOf(r: Rig, sessionId: string, requestId: string): Record<string, unknown> {
  const page = r.sessions.items(sessionId, { limit: 500 });
  const item = page.items.find((entry) => (entry as { requestId?: string }).requestId === requestId);
  if (!item) throw new Error(`no request ${requestId}`);
  return item as Record<string, unknown>;
}

export const ofKind = <K extends SessionsEvent['kind']>(events: SessionsEvent[], kind: K) =>
  events.filter((event): event is Extract<SessionsEvent, { kind: K }> => event.kind === kind);
