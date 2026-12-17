import type { JsonObject } from '@vibench/protocol';
import type { PermissionDecision } from '@vibench/http';
import type { FileTraces, QuotaObservation, RequestBody, ViewAdapter } from '@vibench/sessions';
import type { Answers } from '../domain/question-answer.ts';
import type { Review } from '../domain/issue-sessions/plan-review.ts';
import type { ItemData } from '@vibench/sessions';
import type { MessageOrigin } from '@vibench/http';

// The half of an adapter that makes items (deriveView, readQuota) and the types it reads requests and
// quota into are @vibench/sessions' (kb/plans/coordinator/adapter-move.md); answering stays here.
export type { QuotaObservation, RequestBody };
export type RequestView = Extract<ItemData, { kind: 'request' }>;
export type Interaction =
  | { type: 'respond'; response: JsonObject }
  | { type: 'message'; text: string; origin: MessageOrigin }
  | { type: 'interrupt_then_message'; text: string; origin: MessageOrigin };
export interface AgentAdapter extends ViewAdapter {
  readonly capabilities: { planMode: boolean; questions: boolean; side: boolean };
  readRequest(name: string, input: JsonObject): RequestBody;
  answerQuestion(request: RequestView, answers: Answers): Interaction;
  revisePlan(request: RequestView, review: Review): Interaction;
  /** The user's decision on a permission request. Absent: the agent asks for none. */
  decidePermission?(request: RequestView, decision: PermissionDecision): Interaction;
  declineRequest(request: RequestView, reason: string): Interaction;
  /**
   * The files a tool call (its timeline name and full input) wrote, and the commands it ran: how
   * the server tells the summary a session wrote from one it never touched (domain/summary.ts).
   */
  fileTraces?(name: string, input: Record<string, unknown>): FileTraces;
}
