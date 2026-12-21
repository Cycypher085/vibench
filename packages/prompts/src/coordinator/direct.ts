// The user's words to a Worker and the talk in its session (kb/plans/coordinator/coordinator-interactions.md
// 「直通」「在会话里直接谈」), as the Router reads them: facts only, what to do is the system prompt's.

/** Why the system cancelled the open Questions asked for a Worker: kept on each as its reason (D248). */
export const QUESTIONS_CANCELLED_REASON = 'The user began talking with the Worker directly in its session.';

/** questions_cancelled: the Worker the user began talking with, and the Questions cancelled for it. */
export function questionsCancelledText(c: { worker: string; questions: readonly string[] }): string {
  return `The user began talking with Worker ${c.worker} directly in its session. The open Questions asked for it were cancelled: ${c.questions.join(', ')}.`;
}

/** A Worker the user is talking with directly, as a list of Workers and the read of one say it. */
export const DIRECT_TALK_TEXT = 'taken over by the user';

/** A turn that handled the user's words in the Worker's session as well as other input: those words are not given. */
export const USER_TALKED_TEXT =
  'The user also talked with this Worker directly in its session during this turn. Those words are not shown here.';

export function workerArchivedText(worker: string, refs: readonly string[]): string {
  const followUp = refs.length ? ` Check the remaining tasks and open questions: ${refs.join(', ')}.` : '';
  return `The user archived Worker ${worker}.${followUp}`;
}

export function workerReactivatedText(c: { worker: string }): string {
  return `The user reactivated Worker ${c.worker}.`;
}

/** handed_back: the user asked the Worker to summarize their direct conversation for the Router. */
export function handedBackText(c: { worker: string; event?: 'taken_over' | 'handed_back'; summary?: false }): string {
  if (c.event === 'taken_over') return `The user took over ${c.worker}.`;
  if (c.summary === false) return `The user handed ${c.worker} back without a summary.`;
  return `The user handed ${c.worker} back to the Router.`;
}

/** interrupt_requested: the user asked to interrupt the Worker's turn; how it ended is the turn's own record. */
export function interruptRequestedText(c: { worker: string }): string {
  return `The user requested an interrupt for Worker ${c.worker}. Its turn record says how the turn ended.`;
}
