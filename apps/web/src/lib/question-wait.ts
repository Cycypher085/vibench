import type { Issue, RequestItem, Session } from './api/types.ts';
import { isAlive } from './session-state.ts';
import { deliveryUnresolved } from './question.ts';

export const QUESTION_WAIT_HINT = '回答提问或点「取消」之后，Agent 才会读到这里发的消息。';
const QUESTION_RELEASED_HINT = '发消息不会让这个提问作废，之后仍可以回答或取消。回答在「待你处理」里。';
const CARD_HINT =
  '发消息不会让这个提问作废，之后仍可以回答或取消。请在会话记录的提问卡片上回答。找不到时点「读取更早的记录」。';

export function questionWaitHint(
  issue: Issue,
  session: Session,
  question: RequestItem | undefined,
): string | undefined {
  if (session.readOnly != null || session.waitingForUser !== 'question') return undefined;
  if (question?.request.kind !== 'question' || question.state !== 'pending') return undefined;
  if (deliveryUnresolved(question)) return '这个提问的上一次操作还没确认送达，请先核对会话记录。';
  const main = session.id === issue.run.session?.id;
  const inPending = main && issue.run.attention?.reason === 'question';
  if (!isAlive(session) || question.detached) return inPending ? QUESTION_RELEASED_HINT : CARD_HINT;
  return !main || inPending ? QUESTION_WAIT_HINT : undefined;
}
