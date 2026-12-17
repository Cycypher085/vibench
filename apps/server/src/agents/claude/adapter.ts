import type { JsonObject } from '@vibench/protocol';
import { claudeDecline } from '@vibench/sessions/claude';
import { readQuota } from './quota.ts';
import type { AgentAdapter } from '../interface.ts';
import { invalidRequest } from '../../errors.ts';
import { composeReply } from '@vibench/prompts';
import { checkSubmission } from '../../domain/question-answer.ts';
import { deriveView, fileTraces } from './view.ts';
import { readRequest } from './requests.ts';
import { composeDecision } from './questions.ts';
import { composePermission } from './permissions.ts';

export const claudeAdapter: AgentAdapter = {
  readQuota,
  agent: 'claude', capabilities: { planMode: true, questions: true, side: true },
  deriveView, readRequest, fileTraces,
  answerQuestion(request, submission) {
    const body = request.request;
    if (body.kind !== 'question' || !body.questions) throw invalidRequest('这次提问的格式不认识，不能在这里回答');
    checkSubmission(body.questions, submission);
    return request.detached
      ? { type: 'message', text: composeReply({ kind: 'answers', agent: 'claude', detached: true, questions: body.questions, answers: submission }), origin: 'question_answer' }
      : { type: 'respond', response: composeDecision(request.input, body.questions, submission) };
  },
  revisePlan(request, review) {
    // A plan the Reporter submitted is no request of claude's: it is sent back as a message, as is one
    // claude no longer waits for. A request it waits for is denied with the annotations.
    const native = request.request.kind !== 'plan' || request.request.native;
    const text = composeReply({ kind: 'revision', agent: 'claude', native, detached: request.detached === true, review });
    return !native || request.detached
      ? { type: 'message', text, origin: 'plan_review' }
      : { type: 'respond', response: { behavior: 'deny', message: text } };
  },
  decidePermission(request, decision) {
    if (request.request.kind !== 'permission') throw invalidRequest(`这个请求不是权限请求（${request.toolName}），不能这样回答`);
    return { type: 'respond', response: composePermission(request.input as JsonObject, decision) };
  },
  declineRequest(_request, reason) { return { type: 'respond', response: claudeDecline(reason) }; },
};
