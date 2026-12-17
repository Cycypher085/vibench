import { describe, expect, it } from 'vitest';
import { activityQuestionActions, requestPlace } from '../src/lib/request-place.ts';

// Where the main session's question or plan is handled, as its line in the session pane says (KI-163):
// the issue's pending action (待你处理) holds it only while the issue waits on it; once the issue is
// shelved nothing holds it there, and the line must not send the user to 待你处理.

describe('会话里等你的提问、plan 去哪里处理', () => {
  it('Issue 在等这个提问：指向待你处理（会话页、Issue 栏各自的说法）', () => {
    expect(requestPlace('question', { reason: 'question' }, true)).toEqual({
      type: 'pending',
      text: '在 Issue 页的待你处理里处理',
    });
    expect(requestPlace('question', { reason: 'question' }, false)).toEqual({
      type: 'pending',
      text: '在 Issue 栏的待你处理区处理',
    });
    expect(requestPlace('plan', { reason: 'plan' }, false)).toEqual({
      type: 'pending',
      text: '在 Issue 栏的待你处理区处理',
    });
  });

  it('搁置了（没有关注）：提问就在会话里回答，plan 去它的审阅；都不提待你处理', () => {
    expect(requestPlace('question', null, true)).toEqual({ type: 'here' });
    expect(requestPlace('question', null, false)).toEqual({ type: 'here' });
    expect(requestPlace('plan', null, true)).toEqual({ type: 'review', text: '在这一版的审阅里处理' });
  });

  it('Issue 在等别的事：待你处理里没有它，同搁置', () => {
    expect(requestPlace('question', { reason: 'error' }, true)).toEqual({ type: 'here' });
    expect(requestPlace('plan', { reason: 'question' }, false)).toEqual({
      type: 'review',
      text: '在这一版的审阅里处理',
    });
  });

  it('还没读到 Issue：照旧指向待你处理', () => {
    expect(requestPlace('question', undefined, true)).toEqual({ type: 'pending', text: '在 Issue 页的待你处理里处理' });
  });

  it('任何情况下只有待你处理真的有它时才说「待你处理」', () => {
    const reasons = [undefined, null, 'question', 'plan', 'turn_end', 'error', 'later_reason'] as const;
    for (const kind of ['question', 'plan'] as const)
      for (const reason of reasons)
        for (const onSessionPage of [true, false]) {
          const attention = reason === undefined || reason === null ? reason : { reason };
          const place = requestPlace(kind, attention, onSessionPage);
          const says = 'text' in place && place.text.includes('待你处理');
          expect(says).toBe(attention === undefined || attention?.reason === kind);
        }
  });
});

// The same question in the issue's activity: while the issue waits on it, a line leads up to 待你处理;
// otherwise it is a card, whose opening shows the options (there is no answering there) and whose
// session is where it is answered.
describe('动态里还在等的提问卡片', () => {
  it('还在等、会话能回答：展开只看选项，去会话里回答', () => {
    expect(activityQuestionActions('pending', false)).toEqual({ opens: '展开选项', locate: '在会话里回答' });
  });

  it('会话只能查看：不说回答', () => {
    expect(activityQuestionActions('pending', true)).toEqual({ opens: '展开选项', locate: '在会话里看' });
  });

  it('已回答、已作废：照旧', () => {
    expect(activityQuestionActions('answered', false)).toEqual({ opens: '展开选项和回答', locate: '在会话里看' });
    expect(activityQuestionActions('cancelled', false)).toEqual({ opens: '展开选项和回答', locate: '在会话里看' });
  });
});
