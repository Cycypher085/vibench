import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FakeDispatcher } from './fake-dispatcher.ts';

const DIR = join(import.meta.dirname, '..', 'fixtures');

export interface QuestionFixture {
  /** Where the data comes from. The hand-written one says so. */
  source: { record: string | null; note: string };
  toolUseId: string;
  input: { questions: Array<{ question: string; multiSelect: boolean; options: Array<{ label: string }> }> };
}

export interface ChatAboutThisFixture extends QuestionFixture {
  /** What the user selected in the terminal, by index of the question. */
  chosen: Record<string, string>;
  /** What claude received, word for word. */
  toolResult: { is_error: boolean; content: string };
}

function load<T>(name: string): T {
  return JSON.parse(readFileSync(join(DIR, `${name}.json`), 'utf8')) as T;
}

/** A question claude asked while planning an issue on live: 4 questions, all single select. */
export const livePlanQuestion = () => load<QuestionFixture>('live-plan-mode-question');

/** The user's experiment in the terminal: 3 questions, two answered, then "Chat about this". */
export const chatAboutThis = () => load<ChatAboutThisFixture>('chat-about-this');

/** Written by hand, real data has no multi select: the first question is multi select, the second is not. */
export const multiSelectQuestion = () => load<QuestionFixture>('handwritten-multi-select-question');

export const REQUEST_ID = 'req_question';

/** Reports the question of a fixture as a request of the session. */
export function emitQuestion(
  dispatcher: FakeDispatcher,
  sessionId: string,
  fixture: { toolUseId: string; input: Record<string, unknown> },
  requestId = REQUEST_ID,
): void {
  const payload = { requestId, name: 'AskUserQuestion', toolUseId: fixture.toolUseId, input: fixture.input };
  dispatcher.emit('event.session.request.question', { sessionId, payload } as never);
}
