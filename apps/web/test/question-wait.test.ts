import { expect, it } from 'vitest';
import { questionWaitHint } from '../src/lib/question-wait.ts';
import type { Issue, RequestItem, Session } from '../src/lib/api/types.ts';
import { issue, session, Timeline } from '../src/storybook/fixtures.ts';
import { withChanges } from '../src/storybook/issue-changes.ts';

const since = '2026-12-14T01:00:00.000Z';
const attention = (reason: string) => ({ reason, since, note: null, reportId: null });

/** An issue whose main session is `main`, with what the issue's attention and shelf say. */
function standing(main: Session, run: { attention?: string | null; shelf?: string | null } = {}): Issue {
  return withChanges(issue({ run: { session: main } }), {
    run: {
      attention: run.attention ? attention(run.attention) : null,
      shelf: run.shelf ? { reason: run.shelf, at: since } : null,
    },
  });
}

const PAGING = {
  questions: [
    {
      question: '分页用游标还是页码？',
      header: '分页',
      multiSelect: false,
      options: [{ label: '游标' }, { label: '页码' }],
    },
  ],
};

function asked(fields: Partial<RequestItem> = {}): RequestItem {
  return new Timeline().request('AskUserQuestion', PAGING, 'pending', fields).items.at(-1) as RequestItem;
}

const open = asked();
const detached = asked({ detached: true });
const live = session({ busy: true, waitingForUser: 'question' });
const released = session({ status: 'interrupted', waitingForUser: 'question' });
const older = session({ id: 'older', waitingForUser: 'question' });
const main = standing(live, { attention: 'question' });
const shelved = standing(live, { shelf: 'question' });
const wait = '回答提问或点「取消」之后，Agent 才会读到这里发的消息。';
const pending = '发消息不会让这个提问作废，之后仍可以回答或取消。回答在「待你处理」里。';
const card =
  '发消息不会让这个提问作废，之后仍可以回答或取消。请在会话记录的提问卡片上回答。找不到时点「读取更早的记录」。';
const check = '这个提问的上一次操作还没确认送达，请先核对会话记录。';

it.each<[string, Issue, Session, RequestItem | undefined, string | undefined]>([
  ['原生', main, live, open, wait],
  ['Codex 原生', main, { ...live, agent: 'codex' }, open, wait],
  ['原生已搁置', shelved, live, open, undefined],
  ['较早的原生', main, older, open, wait],
  ['已释放', main, released, open, pending],
  ['已恢复', main, live, detached, pending],
  ['较早的已恢复', main, older, detached, card],
  ['已搁置', shelved, released, detached, card],
  ['未确定', main, live, asked({ answerDelivery: 'unknown' }), check],
  ['发送中', main, released, asked({ detached: true, answerDelivery: 'pending' }), check],
  [
    '失败留有回答',
    main,
    live,
    asked({ detached: true, answerDelivery: 'failed', submission: { answers: [] } }),
    pending,
  ],
  ['只读', main, { ...live, readOnly: 'dead' }, detached, undefined],
  ['不在等', main, { ...live, waitingForUser: null }, open, undefined],
  ['等 plan', main, { ...live, waitingForUser: 'plan' }, open, undefined],
  ['还没读到', main, live, undefined, undefined],
  ['已关闭', main, live, asked({ state: 'cancelled' }), undefined],
])('%s', (_, issue, session, item, expected) => {
  expect(questionWaitHint(issue, session, item)).toBe(expected);
});
