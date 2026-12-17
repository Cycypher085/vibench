import { agyViewAdapter } from '@vibench/sessions';
import { composeReply } from '@vibench/prompts';
import { checkSubmission } from '../../domain/question-answer.ts';
import { agyDecline, readRequest, choicesOf, fileTraces } from '@vibench/sessions/agy';
import { invalidRequest } from '../../errors.ts';
import type { AgentAdapter } from '../interface.ts';

export const agyAdapter: AgentAdapter = {
  ...agyViewAdapter,
  fileTraces,
  readRequest,
  capabilities: { planMode: true, questions: true, side: false },
  answerQuestion(item, submission) {
    const questions = item.request.kind === 'question' ? item.request.questions : undefined;
    if (!questions) throw invalidRequest('无法回答这次 Antigravity 提问');
    checkSubmission(questions, submission);
    for (const a of submission.answers)
      if (a.custom !== undefined && !questions.find((q) => q.id === a.question)?.allowCustom)
        throw invalidRequest('这一题不允许自填答案');
    if (item.detached)
      return {
        type: 'message',
        origin: 'question_answer',
        text: composeReply({ kind: 'answers', agent: 'agy', detached: true, questions, answers: submission }),
      };
    if (submission.comment !== undefined)
      return {
        type: 'interrupt_then_message',
        origin: 'question_answer',
        text: composeReply({
          kind: 'answers',
          agent: 'agy',
          detached: false,
          questions,
          answers: { ...submission, comment: submission.comment },
        }),
      };
    const schema = item.input.requestedSchema as { properties: Record<string, unknown> };
    const content: Record<string, string | string[]> = Object.create(null);
    for (const q of questions) {
      const answer = submission.answers.find((a) => a.question === q.id);
      if (!answer) continue;
      const choices = choicesOf(schema.properties[q.id]);
      const values = answer.labels.map((label) => {
        const option = choices?.find((o) => o.title === label);
        if (!option) throw invalidRequest('Antigravity 选项无法识别');
        return option.const;
      });
      if (values.length) content[q.id] = q.multiSelect ? values : values[0]!;
      if (answer.custom !== undefined) content[q.id + '_other'] = answer.custom;
    }
    return { type: 'respond', response: { action: 'accept', content } };
  },
  revisePlan(item, review) {
    return {
      type: 'message',
      origin: 'plan_review',
      text: composeReply({
        kind: 'revision',
        agent: 'agy',
        native: item.request.native,
        detached: !!item.detached,
        review,
      }),
    };
  },
  declineRequest() {
    return { type: 'respond', response: agyDecline() };
  },
};
