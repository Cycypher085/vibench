// Where the main session's question or plan is handled (KI-163). The issue's pending action (待你处理)
// holds it only while the issue waits on it (its attention is for it); once the issue is shelved, or waits
// on something else, nothing there holds it, and nothing may send the user there: the question is
// answered in the session itself, the plan in the review of its version.

/** What the session pane's line of a request still waiting says, and what it leads to. */
export type RequestPlace =
  /** Held by 待你处理: the line leads there. */
  | { type: 'pending'; text: string }
  /** A question nothing else holds: the session pane shows the card to answer it with. */
  | { type: 'here' }
  /** A plan nothing else holds: the line leads to the review of its version. */
  | { type: 'review'; text: string };

/**
 * `attention` is the issue's: undefined while the issue is not read yet (then as before, to 待你处理),
 * null when nothing is waited on (shelved).
 */
export function requestPlace(
  kind: 'question' | 'plan',
  attention: { reason: string } | null | undefined,
  onSessionPage: boolean,
): RequestPlace {
  if (attention === undefined || attention?.reason === kind)
    return { type: 'pending', text: onSessionPage ? '在 Issue 页的待你处理里处理' : '在 Issue 栏的待你处理区处理' };
  return kind === 'question' ? { type: 'here' } : { type: 'review', text: '在这一版的审阅里处理' };
}

/**
 * A question in the issue's activity drawn as a card (not the line leading up to 待你处理): what opening it
 * shows, and what its way into its session says. Nothing is answered in the activity; a question still
 * waiting is answered in its session, unless that session can only be read.
 */
export function activityQuestionActions(state: string, sessionReadOnly: boolean): { opens: string; locate: string } {
  const pending = state === 'pending';
  return {
    opens: pending ? '展开选项' : '展开选项和回答',
    locate: pending && !sessionReadOnly ? '在会话里回答' : '在会话里看',
  };
}
