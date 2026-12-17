import type { ApiClient } from '@/lib/api/client.ts';
import type { PermissionDecision, RequestAnswer, RequestItem, ToolCallItem } from '@/lib/api/types.ts';
import { composeReply } from '@vibench/prompts';
import { attend, clearInput } from './activities.ts';
import { agentOf } from './prompts.ts';
import { passOn, reply } from './sessions.ts';
import { apiError, isAlive, notFound, type Stage } from './stage.ts';
import { checkNotCompacting, checkUnended, checkWritable } from './workbench.ts';
import { checkPresent } from './worktrees.ts';

// Answering claude's questions. The answer is kept as it arrived; what the server makes of it for
// claude is the server's business, not repeated here. A question left by a restart of the
// dispatcher (detached) is answered with a message of the server's making instead (composeReply of
// @vibench/prompts): every question, with what was answered.

export function questionCalls(
  stage: Stage,
): Pick<ApiClient, 'answerRequest' | 'decideRequest' | 'getRequest' | 'cancelRequest'> {
  return {
    getRequest: (sessionId, requestId) => stage.answer('getRequest', () => findRequest(stage, sessionId, requestId)),
    cancelRequest: (sessionId, requestId) =>
      stage.answer('cancelRequest', () => {
        const session = stage.session(sessionId);
        checkUnended(stage, session.issueId);
        checkWritable(session);
        const item = findRequest(stage, sessionId, requestId);
        checkQuestion(item);
        stage.updateItem(item, { state: 'cancelled', closedReason: 'user' });
        const issue = stage.issue(session.issueId);
        if (issue.run.session?.id === sessionId && !session.waitingForUser) {
          clearInput(stage, sessionId, 'answer');
          if (
            item.detached &&
            !session.busy &&
            !issue.run.attention &&
            session.status !== 'starting' &&
            !session.pendingInputs.length
          )
            attend(stage, issue, 'turn_end');
        }
        if (!item.detached) stage.laterFor(sessionId, 300, () => reply(stage, session));
        return item;
      }),
    answerRequest: (sessionId, requestId, answer) => answerRequest(stage, sessionId, requestId, answer),
    decideRequest: (sessionId, requestId, decision) => decideRequest(stage, sessionId, requestId, decision),
  };
}

function findRequest(stage: Stage, sessionId: string, requestId: string): RequestItem {
  const item = stage
    .items(sessionId)
    .find((held): held is RequestItem => held.kind === 'request' && (held as RequestItem).requestId === requestId);
  if (!item) throw notFound();
  return item;
}

function checkQuestion(item: RequestItem): asserts item is RequestItem & { request: { kind: 'question' } } {
  if (item.request.kind !== 'question')
    throw apiError({ status: 400, code: 'invalid_request', message: '这个请求不是提问' });
  if (item.state !== 'pending')
    throw apiError({ status: 409, code: 'request_not_pending', message: '这个提问已经回答过，或者已作废' });
  if (item.answerDelivery === 'pending' || item.answerDelivery === 'unknown')
    throw apiError({ status: 409, code: 'request_delivery_unresolved', message: '还没确认送到' });
}

/**
 * Allows or denies a tool claude asked to use. A detached one cannot be decided: its call went away
 * with the process. What claude is sent is the server's business; here claude just goes on.
 */
async function decideRequest(
  stage: Stage,
  sessionId: string,
  requestId: string,
  decision: PermissionDecision,
): Promise<RequestItem> {
  await stage.wait();
  checkUnended(stage, stage.session(sessionId).issueId);
  checkWritable(stage.session(sessionId));
  const item = findRequest(stage, sessionId, requestId);
  stage.receivedDecisions.push(structuredClone({ sessionId, requestId, decision }));
  if (item.request.kind !== 'permission') {
    throw apiError({
      status: 400,
      code: 'invalid_request',
      message: `这个请求不是权限请求（${item.toolName}），不能这样回答`,
    });
  }
  const how = stage.world.answers.decideRequest;
  if (how && 'hang' in how) return new Promise(() => undefined);
  if (how && 'fail' in how) throw apiError(how.fail);
  if (item.state !== 'pending' || item.detached) {
    throw apiError({ status: 409, code: 'request_not_pending', message: '这个请求已经决定过，或者已作废' });
  }
  if (!isAlive(stage.session(sessionId))) {
    throw apiError({ status: 409, code: 'session_not_running', message: '会话的进程不在了，先恢复' });
  }
  stage.updateItem(item, { state: 'answered', decision: structuredClone(decision) });
  const call = stage
    .items(sessionId)
    .find((held) => held.kind === 'tool_call' && (held as ToolCallItem).name === item.toolName && held.id < item.id);
  if (call && (call as ToolCallItem).state === 'running')
    stage.updateItem(call, { state: decision.allow ? 'done' : 'error' });
  const session = stage.session(sessionId);
  stage.laterFor(sessionId, 300, () => reply(stage, session));
  return structuredClone(item);
}

/** The request becomes answered and carries what the user sent. A failed answer leaves it pending. */
async function answerRequest(
  stage: Stage,
  sessionId: string,
  requestId: string,
  answer: RequestAnswer,
): Promise<RequestItem> {
  await stage.wait();
  checkUnended(stage, stage.session(sessionId).issueId);
  checkWritable(stage.session(sessionId));
  checkNotCompacting(stage.session(sessionId));
  checkPresent(stage.issue(stage.session(sessionId).issueId));
  const item = findRequest(stage, sessionId, requestId);
  checkQuestion(item);
  const how = stage.world.answers.answerRequest;
  if (how && 'hang' in how) return new Promise(() => undefined);
  if (how && 'fail' in how) throw apiError(how.fail);

  if (item.detached) {
    const asked = stage.session(sessionId);
    const questions = (item.request.questions ?? []).map((question) => ({
      id: question.id,
      question: question.question,
      labels: question.options.map((option) => option.label),
      multiSelect: question.multiSelect,
    }));
    const answers = answer.answers.map((given) => ({ ...given, question: String(given.question) }));
    const text = composeReply({
      kind: 'answers',
      agent: agentOf(asked.agent),
      detached: true,
      questions,
      answers: answer.comment === undefined ? { answers } : { answers, comment: answer.comment },
    });
    const delay = passOn(stage, asked, text, 'question_answer');
    stage.updateItem(item, { state: 'answered', answer: structuredClone(answer) });
    stage.laterFor(sessionId, delay + 300, () => reply(stage, asked));
    return structuredClone(item);
  }
  if (!isAlive(stage.session(sessionId))) {
    throw apiError({ status: 409, code: 'session_not_running', message: '会话的进程不在了，先恢复' });
  }
  stage.updateItem(item, { state: 'answered', answer: structuredClone(answer) });
  // The tool call claude asked with has its result now.
  const call = stage
    .items(sessionId)
    .find((held) => held.kind === 'tool_call' && (held as ToolCallItem).name === item.toolName && held.id < item.id);
  if (call && (call as ToolCallItem).state === 'running') stage.updateItem(call, { state: 'done' });
  // claude has its answer and goes on in the same turn.
  const session = stage.session(sessionId);
  stage.laterFor(sessionId, 300, () => reply(stage, session));
  return structuredClone(item);
}
