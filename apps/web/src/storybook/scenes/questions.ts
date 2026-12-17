import type { RequestAnswer, RequestItem } from '@/lib/api/types.ts';
import type { World } from '../fake-server.ts';
import { session, Timeline } from '../fixtures.ts';
import { opened, scene } from './timeline.ts';

// claude's questions: waiting, answered, turned down with a comment, void, left by a restart of the
// dispatcher, and the shapes of question the card knows and does not know.

/** The question of the scenes below, written by hand: one choice, then several. */
const LOGIN_QUESTION = {
  questions: [
    {
      question: '登录状态保存在哪里？',
      header: '登录状态',
      multiSelect: false,
      options: [
        { label: 'Cookie', description: '服务端会话，HttpOnly cookie。' },
        { label: 'localStorage', description: '前端保存 token。' },
      ],
    },
    {
      question: '要支持哪些登录方式？',
      header: '登录方式',
      multiSelect: true,
      options: [{ label: '用户名和密码' }, { label: 'GitHub' }, { label: '邮件验证码' }],
    },
  ],
};

/** The turn up to claude's question, waiting or answered. */
function asked(how: QuestionState = {}): Timeline {
  const { state = 'pending', answer } = how;
  return opened()
    .text('开始之前有一个问题需要你决定。')
    .request('AskUserQuestion', LOGIN_QUESTION, state, answer === undefined ? {} : { answer });
}

export function question(): World {
  const t = asked();
  return scene({ run: { session: session({ busy: true, lastSeq: t.lastSeq }) } }, t);
}

// ---- the question card ----

/** How the request of a question scene stands: waiting by default, or answered with what the user sent. */
interface QuestionState {
  state?: RequestItem['state'];
  answer?: RequestAnswer;
}
