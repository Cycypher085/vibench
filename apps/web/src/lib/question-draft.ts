import type { AnswerDraft, Question, QuestionDraft } from './question.ts';

// What the user has filled in on a question card, kept in the browser until it is sent: leaving
// the issue page or reloading does not lose it. It is kept as filled in, never trimmed.

/** The part of the browser's Storage that is used. */
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Access to sessionStorage itself can be denied. */
export function tabQuestionDrafts(): DraftStore {
  let storage: DraftStorage | undefined;
  try {
    storage = window.sessionStorage;
  } catch {
    // Keep the form usable when the browser refuses storage.
  }
  return createDraftStore(storage);
}

/** A request id is only unique within its session. */
export interface RequestRef {
  sessionId: string;
  requestId: string;
}

export type DraftStore = ReturnType<typeof createDraftStore>;

/**
 * The drafts in a storage. This is the edge to the browser: a storage that refuses (a private
 * window, no room left) or holds something unusable must not stop the card from being filled in,
 * so nothing here throws; the card then simply starts empty and is not kept.
 */
export function createDraftStore(storage: DraftStorage | undefined) {
  return {
    /** The draft kept for this request, if it still fits the questions. */
    load(request: RequestRef, questions: Question[]): AnswerDraft | undefined {
      try {
        const text = storage?.getItem(keyOf(request));
        if (text === null || text === undefined) return undefined;
        const draft: unknown = JSON.parse(text);
        return fits(draft, questions) ? draft : undefined;
      } catch {
        return undefined;
      }
    },

    /** A draft with nothing in it leaves no record. */
    save(request: RequestRef, draft: AnswerDraft): void {
      try {
        if (isEmpty(draft)) storage?.removeItem(keyOf(request));
        else storage?.setItem(keyOf(request), JSON.stringify(draft));
      } catch {
        // Not kept; the card goes on working.
      }
    },

    clear(request: RequestRef): void {
      try {
        storage?.removeItem(keyOf(request));
      } catch {
        // Nothing to do about it.
      }
    },
  };
}

const PREFIX = 'vibench:question-draft:';

function keyOf({ sessionId, requestId }: RequestRef): string {
  return `${PREFIX}${sessionId}:${requestId}`;
}

/** Every unsent answer this tab holds (logging out, or the hosted page forgetting its host). */
export function clearQuestionDrafts(storage: Storage | undefined): void {
  try {
    for (const key of Object.keys(storage ?? {})) if (key.startsWith(PREFIX)) storage!.removeItem(key);
  } catch {
    // Nothing to do about it.
  }
}

function isEmpty(draft: AnswerDraft): boolean {
  return draft.comment === '' && draft.questions.every((held) => held.labels.length === 0 && held.custom === '');
}

/** What is kept may be from another version of the web, or not a draft at all. */
function fits(draft: unknown, questions: Question[]): draft is AnswerDraft {
  if (!isRecord(draft) || typeof draft.comment !== 'string') return false;
  const { questions: held } = draft;
  if (!Array.isArray(held) || held.length !== questions.length) return false;
  return questions.every((question, index) => fitsQuestion(held[index], question));
}

function fitsQuestion(held: unknown, question: Question): held is QuestionDraft {
  if (!isRecord(held)) return false;
  const { labels, customOn, custom } = held;
  if (typeof customOn !== 'boolean' || typeof custom !== 'string' || !Array.isArray(labels)) return false;
  const known = question.options.map((option) => option.label);
  if (!labels.every((label) => known.includes(label)) || new Set(labels).size !== labels.length) return false;
  // One choice: an option or the user's own answer, not both.
  return question.multiSelect || labels.length + (customOn ? 1 : 0) <= 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
